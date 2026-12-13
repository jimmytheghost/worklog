import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { activityMinute } from "./rollout.js";
import type { RolloutEvidence } from "./rollout-evidence.js";
import type { CodexIndexSnapshot, CodexThreadRecord, RolloutMetadata, TokenBucket, TurnEvidence } from "./types.js";

type Turns = ReadonlyMap<string, TurnEvidence>;
type Earlier = { id: string; evidence: RolloutEvidence };

// Only look for compressed predecessors of indexed threads with independent
// turn history. A filename is a candidate, never proof of a session or turn.
export async function earlierArchives(root: string, index: CodexIndexSnapshot, selected: Set<string | undefined>) {
  const ids = new Set(Array.from(index.turnEvidence.values(), turn => turn.threadId));
  const candidates = new Map<string, string>();
  if (!ids.size) return candidates;
  async function visit(directory: string, levels: number): Promise<void> {
    if (!(await lstat(directory).catch(() => undefined))?.isDirectory()) return;
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const file = join(directory, entry.name);
      if (levels > 0) {
        if (entry.isDirectory() && (levels === 3 ? /^\d{4}$/ : /^\d{2}$/).test(entry.name)) {
          await visit(file, levels - 1);
        }
        continue;
      }
      if (!entry.isFile() || selected.has(file) || selected.has(file.slice(0, -4))) continue;
      const id = /^rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-([a-zA-Z0-9-]+)\.jsonl\.zst$/.exec(entry.name)?.[1];
      if (id && ids.has(id)) candidates.set(file, id);
    }
  }
  await visit(join(root, "sessions"), 3);
  await visit(join(root, "archived_sessions"), 0);
  return candidates;
}

function usable(source: RolloutEvidence | undefined, id: string): source is RolloutEvidence {
  if (!source || source.invalid || !source.ticks.length) return false;
  const [header] = source.headers;
  return header?.id === id && source.ticks.every((tick, i) =>
    tick.ordinal > header.ordinal && tick.instant >= (source.ticks[i - 1]?.instant ?? header.instant));
}

// A copied parent header can precede a child's own work. Validate every
// reading against its containing turn. Never reopen the foreign section
// for lifecycle, repository, activity or cumulative checkpoint collection.
function verifiedTurns(source: RolloutEvidence, id: string, turns: Turns): boolean {
  let cursor = 0;
  const { markers, ticks } = source;
  if (ticks[0]!.total !== ticks[0]!.last) return false;
  for (const tick of ticks) {
    while (cursor < markers.length && markers[cursor]!.ordinal < tick.ordinal) cursor++;
    const context = markers[cursor - 1];
    if (context?.kind !== "turn_context") return false;
    const key = context.turnId;
    const proof = turns.get(key);
    if (proof?.threadId !== id) return false;
    let left = cursor - 1;
    let right = cursor;
    while (markers[left]?.kind === "turn_context" && markers[left]?.turnId === key) left--;
    while (markers[right]?.kind === "turn_context" && markers[right]?.turnId === key) right++;
    const start = markers[left], end = markers[right];
    if (start?.kind !== "task_started" || start.turnId !== key || end?.turnId !== key ||
        end.kind !== (proof.status === "completed" ? "task_complete" : "turn_aborted") ||
        start.ordinal !== proof.startOrdinal || end.ordinal !== proof.endOrdinal ||
        source.headers.some(h => h.ordinal > start.ordinal && h.ordinal < end.ordinal) ||
        tick.instant < start.instant || tick.instant > end.instant ||
        Date.parse(start.instant) < proof.startedAt * 1000 ||
        Date.parse(start.instant) > (proof.startedAt + 1) * 1000 ||
        Math.floor(Date.parse(end.instant) / 1000) !== proof.completedAt) return false;
  }
  return true;
}

// Count a verified segment from its own start, never from the inherited
// balance in the next file. An identical reading adds zero. On reset use
// only the explicitly reported latest increment and retain partial quality.
function segment(source: RolloutEvidence, earlier: boolean) {
  const buckets = new Map<string, TokenBucket>();
  let previous = 0;
  for (const tick of source.ticks) {
    const instant = activityMinute(tick.instant);
    const reset = tick.total < previous;
    const increase = reset ? tick.last : tick.total - previous;
    if (earlier && (reset || (increase !== 0 && increase !== tick.last))) return;
    const bucket = buckets.get(instant) ?? { instant, tokens: 0, partial: earlier, corrected: true };
    bucket.tokens = bucket.tokens! + increase;
    if (!Number.isSafeInteger(bucket.tokens)) return;
    if (reset || (increase !== 0 && increase !== tick.last)) bucket.partial = true;
    buckets.set(instant, bucket);
    previous = tick.total;
  }
  return buckets;
}

function copiedPrefix(source: RolloutEvidence, thread: CodexThreadRecord,
  donors: ReadonlyMap<string, RolloutEvidence>, turns: Turns): number {
  const { parent, fork } = source.headers[0]!;
  const first = source.ticks[0]!;
  if (fork) {
    if (fork === thread.id || (parent && parent !== fork)) return 0;
    const original = donors.get(fork);
    if (!original) return 0;
    const prior = original.ticks;
    // A fork replays a contiguous sequence of full total + last counter
    // vectors almost instantaneously. Require the next independent delta
    // to continue from the exact end of that sequence.
    let length = 0;
    for (const [i, tick] of prior.entries()) {
      if (tick.signature !== first.signature) continue;
      let n = 0;
      while (n < source.ticks.length && prior[i + n]?.signature === source.ticks[n]!.signature &&
             prior[i + n]!.instant < thread.createdAt) n++;
      length = Math.max(length, n);
    }
    const last = source.ticks[length - 1], next = source.ticks[length];
    if (length < 2 || !last || !next || Date.parse(last.instant) - Date.parse(first.instant) >= 1000 ||
        next.total - next.last !== last.total) return 0;
    return length;
  }

  // A resumed subagent may repeat a previous sibling's endpoint in that
  // sibling's turn context before any task of its own.
  const context = source.markers[0];
  if (!parent || context?.kind !== "turn_context" || context.ordinal >= first.ordinal ||
      first.total === first.last || (source.markers[1]?.ordinal ?? Infinity) < first.ordinal) return 0;
  const owner = turns.get(context.turnId)?.threadId;
  if (!owner || owner === thread.id) return 0;
  const sibling = donors.get(owner);
  if (sibling?.headers[0]?.parent !== parent) return 0;
  const last = sibling.ticks.at(-1)!;
  return last.instant < thread.createdAt && last.signature === first.signature ? 1 : 0;
}

function removePrefix(rollout: RolloutMetadata, source: RolloutEvidence, length: number) {
  const copied = new Map<string, number>();
  for (let i = 0; i < length; i++) {
    const tick = source.ticks[i]!;
    const instant = activityMinute(tick.instant);
    const previous = source.ticks[i - 1];
    const delta = !previous || tick.total < previous.total ? tick.last : tick.total - previous.total;
    copied.set(instant, (copied.get(instant) ?? 0) + delta);
  }
  const buckets = rollout.tokenBuckets?.map(bucket => {
    const skip = copied.get(bucket.instant);
    if (skip === undefined || bucket.tokens === null || skip > bucket.tokens) return bucket;
    copied.delete(bucket.instant);
    // A minute containing only inherited observations is unknown, not a
    // measured zero. Keep any independent activity in the very same minute.
    const measuredZero = source.ticks.slice(length).some(tick =>
      activityMinute(tick.instant) === bucket.instant && tick.last === 0);
    return { ...bucket, tokens: bucket.tokens === skip && !measuredZero ? null : bucket.tokens - skip,
      partial: true, corrected: true as const };
  });
  if (!copied.size && buckets) rollout.tokenBuckets = buckets;
}

export function reconcileRollouts(index: CodexIndexSnapshot, metadata: Map<string, RolloutMetadata>,
  indexed: ReadonlyMap<string, RolloutEvidence>, earlier: Earlier[]) {
  // A matching vector is useful only if the original session contributed
  // its own minute evidence. Pre-start records can exist in a valid file.
  const donors = new Map<string, RolloutEvidence>();
  for (const thread of index.threads) {
    const source = indexed.get(thread.id);
    if (!usable(source, thread.id) || source.headers.length !== 1 ||
        source.ticks[0]!.instant < thread.createdAt) continue;
    const minutes = new Set(metadata.get(thread.id)?.tokenBuckets?.filter(b => b.tokens !== null).map(b => b.instant));
    if (source.ticks.every(tick => minutes.has(activityMinute(tick.instant)))) donors.set(thread.id, source);
  }

  const owners = new Map<string, RolloutEvidence | null>();
  const repeated = new Set<string>();
  for (const source of [...indexed.values(), ...earlier.map(r => r.evidence)]) {
    for (const tick of source.ticks) {
      const owner = owners.get(tick.signature);
      if (owner !== undefined && owner !== source) owners.set(tick.signature, null);
      else owners.set(tick.signature, source);
      const key = tick.instant + "/" + tick.signature;
      if (repeated.has(key)) owners.set(tick.signature, null);
      repeated.add(key);
    }
  }
  const independent = (source: RolloutEvidence, id: string) =>
    source.ticks.every(tick => owners.get(tick.signature) === source) && verifiedTurns(source, id, index.turnEvidence);

  for (const thread of index.threads) {
    const { id } = thread;
    const source = indexed.get(id), original = metadata.get(id);
    if (!original || !usable(source, id) || source.ticks[0]!.instant < thread.createdAt) continue;
    const [header, foreign] = source.headers;
    if (thread.indexedParentSessionId && thread.indexedParentSessionId !== header?.parent) continue;
    // Cache raw evidence only. Re-evaluate all joins on each index snapshot.
    const rollout = { ...original };
    metadata.set(id, rollout);
    if (source.headers.length === 2 && foreign && foreign.id !== id &&
        header?.parent === foreign.id && header.fork === foreign.id &&
        foreign.ordinal < source.ticks[0]!.ordinal && !rollout.tokenBuckets?.length &&
        source.ticks.at(-1)!.total === thread.indexedTokens && independent(source, id)) {
      const verified = segment(source, false);
      if (verified) rollout.tokenBuckets = [...verified.values()];
    }
    if (source.headers.length !== 1) continue;
    const length = copiedPrefix(source, thread, donors, index.turnEvidence);
    if (length) removePrefix(rollout, source, length);
    if (header?.parent || header?.fork) continue;

    const predecessors = earlier.filter(r => r.id === id && usable(r.evidence, id) &&
      r.evidence.headers.length === 1 && !r.evidence.headers[0]?.parent && !r.evidence.headers[0]?.fork &&
      r.evidence.ticks.at(-1)!.instant < thread.createdAt && independent(r.evidence, id));
    if (predecessors.length !== 1) continue;
    const verified = segment(predecessors[0]!.evidence, true);
    if (!verified) continue;
    for (const bucket of rollout.tokenBuckets ?? []) {
      const prior = verified.get(bucket.instant);
      if (!prior) verified.set(bucket.instant, bucket);
      else prior.tokens = prior.tokens! + (bucket.tokens ?? 0);
    }
    const combined = [...verified.values()];
    if (combined.every(b => b.tokens === null || Number.isSafeInteger(b.tokens))) {
      rollout.tokenBuckets = combined.sort((a, b) => a.instant.localeCompare(b.instant));
    }
  }
}
