import { createReadStream } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";

import type { CodexSessionStatus, CumulativeTokenObservation, RolloutMetadata, TokenBucket } from "./types.js";

function nonnegativeInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function isoInstant(value: unknown): string | undefined {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return undefined;
  return new Date(value).toISOString();
}

// Codex-era IANA time zones have minute-aligned offsets. One observation per
// UTC minute preserves local day boundaries without storing each token event.
export function activityMinute(instant: string): string {
  return `${instant.slice(0, 16)}:00.000Z`;
}

function cumulativeSnapshot(
  lineNumber: number,
  timestamp: unknown,
  info: unknown,
): CumulativeTokenObservation | undefined {
  const observedAt = isoInstant(timestamp);
  if (observedAt === undefined) return undefined;
  const unavailable = (): CumulativeTokenObservation => ({
    lineNumber,
    observedAt,
    countersAvailable: false,
  });
  if (typeof info !== "object" || info === null) return unavailable();
  const total = (info as Record<string, unknown>).total_token_usage;
  if (typeof total !== "object" || total === null) return unavailable();
  const counters = total as Record<string, unknown>;
  const inputTokens = nonnegativeInteger(counters.input_tokens);
  const cachedTokens = nonnegativeInteger(counters.cached_input_tokens);
  const cacheWriteTokens = nonnegativeInteger(counters.cache_write_input_tokens);
  const outputTokens = nonnegativeInteger(counters.output_tokens);
  const reasoningTokens = nonnegativeInteger(counters.reasoning_output_tokens);
  const totalTokens = nonnegativeInteger(counters.total_tokens);
  if (
    inputTokens === undefined ||
    cachedTokens === undefined ||
    cacheWriteTokens === undefined ||
    outputTokens === undefined ||
    reasoningTokens === undefined ||
    totalTokens === undefined
  ) {
    return unavailable();
  }
  return {
    lineNumber,
    observedAt,
    countersAvailable: true,
    inputTokens,
    cachedTokens,
    cacheWriteTokens,
    outputTokens,
    reasoningTokens,
    totalTokens,
  };
}

function normalizedTerminalStatus(value: string): CodexSessionStatus | undefined {
  if (value === "task_complete") return "completed";
  if (value === "turn_aborted") return "interrupted";
  return undefined;
}

// Node can finish a truncated Zstandard stream without an error. Codex writes
// a single frame with a declared content size. Reject unverifiable prefixes.
async function frameSize(file: FileHandle, compressed: number): Promise<number> {
  const { buffer, bytesRead } = await file.read(Buffer.alloc(18), 0, 18, 0);
  const header = buffer.subarray(0, bytesRead);
  if (header.readUInt32LE(0) !== 0xfd2fb528) throw new Error("Invalid Zstandard frame");
  const descriptor = header.readUInt8(4);
  // The frame header has an optional window descriptor, optional dictionary
  // ID, then the content size. Two-byte sizes are biased by 256.
  const singleSegment = (descriptor & 0x20) !== 0;
  const width = [singleSegment ? 1 : 0, 2, 4, 8][descriptor >> 6];
  if (!width) throw new Error("Missing Zstandard content size");
  const dictionaryBytes = [0, 1, 2, 4][descriptor & 3]!;
  const offset = (singleSegment ? 5 : 6) + dictionaryBytes;
  // A decoder can produce every output byte even if the final checksum
  // is missing. Walk only block headers to verify the exact frame boundary.
  let position = offset + width;
  const block = Buffer.alloc(3);
  while (true) {
    if ((await file.read(block, 0, 3, position)).bytesRead !== 3) throw new Error("Missing block");
    const bits = block.readUIntLE(0, 3);
    const type = (bits >> 1) & 3;
    if (type === 3) throw new Error("Reserved block type");
    position += 3 + (type === 1 ? 1 : bits >> 3);
    if (bits & 1) break;
  }
  if (position + (descriptor & 4 ? 4 : 0) !== compressed) throw new Error("Invalid frame boundary");
  if (width === 8) return Number(header.readBigUInt64LE(offset));
  return header.readUIntLE(offset, width) + (width === 2 ? 256 : 0);
}

export async function readRolloutMetadata(filename: string, sessionId: string, startedAt: string): Promise<RolloutMetadata> {
  if (!filename.endsWith(".zst")) {
    return parseRollout(createReadStream(filename), sessionId, startedAt, false);
  }
  const file = await open(filename, "r");
  try {
    const compressed = (await file.stat()).size;
    const expected = await frameSize(file, compressed);
    const decoder = createZstdDecompress();
    let decoded = 0;
    decoder.on("data", (chunk: Buffer) => { decoded += chunk.length; });
    // Observe both stream errors and parser errors, including late decoder failures.
    const [metadata] = await Promise.all([
      parseRollout(decoder, sessionId, startedAt, true),
      pipeline(file.createReadStream({ start: 0 }), decoder),
    ]);
    if (decoded !== expected || decoder.bytesWritten !== compressed) throw new Error("Incomplete Zstandard frame");
    return metadata;
  } finally {
    await file.close();
  }
}

// Only allowlisted counter, activity and lifecycle metadata leaves this parser.
async function parseRollout(input: Readable, sessionId: string, startedAt: string, archived: boolean): Promise<RolloutMetadata> {
  const lines = createInterface({ input, crlfDelay: Infinity });
  let lineNumber = 0;
  let latestTokenObservation: CumulativeTokenObservation | undefined;
  let parentSessionId: string | undefined;
  let terminalStatus: CodexSessionStatus | undefined;
  let terminalAt: string | undefined;
  let terminalDurationMilliseconds: number | undefined;
  let malformedMetadataLines = 0;
  let missingCumulativeCounters = false;
  const tokenBuckets = new Map<string, TokenBucket>();
  let previousTotal: number | undefined;
  let sawSessionStart = false;
  let gap = false;
  let belongsToSession = !archived;
  const activityMinutes = new Set<string>();

  for await (const line of lines) {
    lineNumber += 1;
    const relevant =
      line.includes('"type":"event_msg"') ||
      line.includes('"type": "event_msg"') ||
      line.includes('"type":"session_meta"') ||
      line.includes('"type": "session_meta"');
    if (!relevant) continue;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      malformedMetadataLines += 1;
      gap = true;
      continue;
    }
    if (typeof record !== "object" || record === null) continue;
    const envelope = record as Record<string, unknown>;
    const payload = envelope.payload;
    if (typeof payload !== "object" || payload === null) continue;
    const metadata = payload as Record<string, unknown>;

    if (envelope.type === "session_meta") {
      belongsToSession = metadata.id === sessionId;
      if (belongsToSession) sawSessionStart = true;

      if (belongsToSession && typeof metadata.parent_thread_id === "string" && metadata.parent_thread_id.length > 0) {
        parentSessionId = metadata.parent_thread_id;
      }
      continue;
    }
    // Forked rollouts can contain replayed envelopes from another session.
    // None of that session's activity, lifecycle, or counters belongs to this one.
    if (!belongsToSession || envelope.type !== "event_msg" || typeof metadata.type !== "string") continue;

    if (["token_count", "task_started", "task_complete", "turn_aborted"].includes(metadata.type)) {
      const instant = isoInstant(envelope.timestamp);
      if (instant !== undefined) activityMinutes.add(activityMinute(instant));
    }

    if (metadata.type === "token_count") {
      const instant = isoInstant(envelope.timestamp);
      if (!instant && belongsToSession) gap = true;
      if (instant && belongsToSession && instant >= startedAt) {
        const info = metadata.info as {
          total_token_usage?: { total_tokens?: unknown };
          last_token_usage?: { total_tokens?: unknown };
        } | null;
        const total = nonnegativeInteger(info?.total_token_usage?.total_tokens);
        const last = nonnegativeInteger(info?.last_token_usage?.total_tokens);
        const minute = activityMinute(instant);
        const bucket = tokenBuckets.get(minute) ?? { instant: minute, tokens: null, partial: false };
        let increment: number | undefined;
        if (total === undefined) {
          gap = true;
        } else {
          if (previousTotal === total) {
            increment = 0;
          } else if (!gap && previousTotal !== undefined && total >= previousTotal) {
            increment = total - previousTotal;
          } else if (!gap && previousTotal === undefined && sawSessionStart &&
              (last === total || (last === undefined && !parentSessionId))) {
            increment = total;
          } else {
            // Across a reset, inherited baseline, or gap only the explicitly
            // reported latest increment can be placed at this timestamp.
            if (last !== undefined && last <= total) increment = last;
            bucket.partial = true;
          }
          previousTotal = total;
          gap = false;
        }
        if (increment === undefined) bucket.partial = true;
        else bucket.tokens = (bucket.tokens ?? 0) + increment;
        tokenBuckets.set(minute, bucket);
      }
      const selected = cumulativeSnapshot(lineNumber, envelope.timestamp, metadata.info);
      if (selected !== undefined) {
        latestTokenObservation = selected;
        missingCumulativeCounters = !selected.countersAvailable;
      }
      continue;
    }

    const status = normalizedTerminalStatus(metadata.type);
    if (status !== undefined) {
      terminalStatus = status;
      terminalAt =
        isoInstant(metadata.completed_at) ?? isoInstant(envelope.timestamp) ?? terminalAt;
      const duration = nonnegativeInteger(metadata.duration_ms);
      if (duration !== undefined) terminalDurationMilliseconds = duration;
    } else if (metadata.type === "task_started") {
      terminalStatus = undefined;
      terminalAt = undefined;
      terminalDurationMilliseconds = undefined;
    }
  }

  if (archived && !sawSessionStart) throw new Error("Archive does not identify the indexed session");
  return {
    tokenBuckets: [...tokenBuckets.values()],
    activityMinutes: [...activityMinutes],
    ...(latestTokenObservation === undefined ? {} : { latestTokenObservation }),
    ...(parentSessionId === undefined ? {} : { parentSessionId }),
    ...(terminalStatus === undefined ? {} : { terminalStatus }),
    ...(terminalAt === undefined ? {} : { terminalAt }),
    ...(terminalDurationMilliseconds === undefined ? {} : { terminalDurationMilliseconds }),
    malformedMetadataLines,
    missingCumulativeCounters,
  };
}
