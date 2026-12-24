import { createReadStream } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";

import { captureEvidence, isoInstant, nonnegativeInteger, readCounters, type RolloutEvidence } from "./rollout-evidence.js";
import type { CodexSessionStatus, CumulativeTokenObservation, RolloutMetadata, TokenBucket } from "./types.js";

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
  const counters = readCounters((info as Record<string, unknown> | null)?.total_token_usage);
  return counters
    ? { lineNumber, observedAt, countersAvailable: true, ...counters }
    : { lineNumber, observedAt, countersAvailable: false };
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

export async function readRolloutMetadata(
  filename: string,
  sessionId: string,
  startedAt: string,
  onEvidence?: (evidence: RolloutEvidence) => void,
): Promise<RolloutMetadata> {
  const evidence: RolloutEvidence | undefined = onEvidence && { headers: [], markers: [], ticks: [], invalid: false };
  if (!filename.endsWith(".zst")) {
    const metadata = await parseRollout(createReadStream(filename), sessionId, startedAt, false, evidence);
    if (evidence) onEvidence?.(evidence);
    return metadata;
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
      parseRollout(decoder, sessionId, startedAt, true, evidence),
      pipeline(file.createReadStream({ start: 0 }), decoder),
    ]);
    if (decoded !== expected || decoder.bytesWritten !== compressed) throw new Error("Incomplete Zstandard frame");
    if (evidence) onEvidence?.(evidence);
    return metadata;
  } finally {
    await file.close();
  }
}

// A single compaction can contain tens of MB of replayed messages. readline
// materializes the whole string before we can reject it. Inspect only the
// envelope and direct event kind, never nested types in replayed content.
const envelopeType = /^\s*\{\s*(?:"timestamp"\s*:\s*"[^"\\]*"\s*,\s*)?(?:"ordinal"\s*:\s*\d+\s*,\s*)?"type"\s*:\s*"([a-z_]+)"/;
const ignoredEvent = /^\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(?:item_completed|user_message|agent_message)"/;
const maxMetadataBytes = 4 * 1024 * 1024;
const prefixBytes = 1024;

function canSkipRow(prefix: string): boolean {
  const match = envelopeType.exec(prefix);
  if (!match) return false;
  return match[1] === "compacted" || match[1] === "response_item" ||
    (match[1] === "event_msg" && ignoredEvent.test(prefix.slice(match[0].length)));
}

async function* rolloutLines(input: Readable): AsyncGenerator<string> {
  let parts: Buffer[] = [];
  let size = 0;
  let skipping = false;
  let afterCR = false;
  for await (const chunk of input) {
    const bytes: Buffer = chunk;
    let offset: number = afterCR && bytes[0] === 10 ? 1 : 0;
    afterCR = false;
    let cr = bytes.indexOf(13, offset);
    let lf = bytes.indexOf(10, offset);
    while (offset < bytes.length) {
      const end = cr < 0 ? lf : lf < 0 ? cr : Math.min(cr, lf);
      const part = bytes.subarray(offset, end < 0 ? bytes.length : end);
      if (!skipping) {
        size += part.length;
        // Fail this rollout through the collector's unreadable-file path
        // instead of silently losing a session boundary or exhausting the service.
        if (size > maxMetadataBytes) throw new Error("Oversized rollout metadata");
        parts.push(part);
        if (end < 0 && size >= prefixBytes && size - part.length < prefixBytes &&
            canSkipRow(Buffer.concat(parts, prefixBytes).toString("utf8"))) {
          skipping = true;
          parts = [];
        }
      }
      if (end < 0) break;
      // Ignored lines still occupy a physical evidence ordinal.
      yield skipping ? "" : (parts.length === 1 ? part : Buffer.concat(parts, size)).toString("utf8");
      parts = [];
      size = 0;
      skipping = false;
      offset = end + 1;
      if (end === cr) {
        afterCR = offset === bytes.length;
        if (lf === offset) offset++;
        cr = bytes.indexOf(13, offset);
      }
      if (lf >= 0 && lf < offset) lf = bytes.indexOf(10, offset);
    }
  }
  if (skipping || size) yield skipping ? "" : Buffer.concat(parts, size).toString("utf8");
}

// Only allowlisted counter, activity and lifecycle metadata leaves this parser.
async function parseRollout(
  input: Readable,
  sessionId: string,
  startedAt: string,
  archived: boolean,
  evidence?: RolloutEvidence,
): Promise<RolloutMetadata> {
  let lineNumber = 0;
  let latestTokenObservation: CumulativeTokenObservation | undefined;
  let parentSessionId: string | undefined;
  let terminalStatus: CodexSessionStatus | undefined;
  let terminalAt: string | undefined;
  let terminalDurationMilliseconds: number | undefined;
  let malformedMetadataLines = 0;
  let missingCumulativeCounters = false;
  let onlyNullTokenInfo = true;
  const tokenBuckets = new Map<string, TokenBucket>();
  let previousTotal: number | undefined;
  let sawSessionStart = false;
  let gap = false;
  let belongsToSession = !archived;
  const activityMinutes = new Set<string>();

  for await (const line of rolloutLines(input)) {
    lineNumber += 1;
    const relevant =
      line.includes('"type":"event_msg"') ||
      line.includes('"type": "event_msg"') ||
      line.includes('"type":"session_meta"') ||
      line.includes('"type": "session_meta"');
    if (!relevant && !(evidence && /"type"\s*:\s*"(?:turn_context|event_msg|session_meta)"/.test(line))) continue;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      if (evidence) evidence.invalid = true;
      if (relevant) {
        malformedMetadataLines += 1;
        gap = true;
      }
      continue;
    }
    if (typeof record !== "object" || record === null) continue;
    const envelope = record as Record<string, unknown>;
    if (evidence) captureEvidence(evidence, lineNumber - 1, envelope);
    if (!relevant) continue;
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
      onlyNullTokenInfo &&= sawSessionStart && metadata.info === null && instant !== undefined && instant >= startedAt;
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

  if (evidence && !sawSessionStart) evidence.invalid = true;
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
    ...(latestTokenObservation && onlyNullTokenInfo ? { onlyNullTokenInfo: true as const } : {}),
  };
}
