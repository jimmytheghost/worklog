// Transient only. Neither these records nor their join keys are normalized events.
export interface RolloutEvidence {
  headers: Array<{ ordinal: number; instant: string; id: string; parent?: string; fork?: string }>;
  markers: Array<{
    ordinal: number;
    instant: string;
    kind: "task_started" | "turn_context" | "task_complete" | "turn_aborted";
    turnId: string;
  }>;
  ticks: Array<{ ordinal: number; instant: string; total: number; last: number; signature: string }>;
  invalid: boolean;
}

export function nonnegativeInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function isoInstant(value: unknown): string | undefined {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return undefined;
  return new Date(value).toISOString();
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function readCounters(value: unknown) {
  if (typeof value !== "object" || value === null) return undefined;
  const counters = value as Record<string, unknown>;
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
    return undefined;
  }
  return { inputTokens, cachedTokens, cacheWriteTokens, outputTokens, reasoningTokens, totalTokens };
}

// Read across session boundaries for later verification. The ordinary rollout
// parser still limits its counters and lifecycle events to the indexed session.
export function captureEvidence(evidence: RolloutEvidence, ordinal: number, envelope: Record<string, unknown>): void {
  if (envelope.type !== "session_meta" && envelope.type !== "turn_context" && envelope.type !== "event_msg") return;
  if (typeof envelope.payload !== "object" || !envelope.payload || Array.isArray(envelope.payload)) {
    evidence.invalid = true;
    return;
  }
  const payload = envelope.payload as Record<string, unknown>;
  if (envelope.type === "session_meta") {
    const { id, parent_thread_id: parent, forked_from_id: fork } = payload;
    const instant = isoInstant(payload.timestamp);
    if (!instant || !identifier(id) || (parent != null && !identifier(parent)) || (fork != null && !identifier(fork))) {
      evidence.invalid = true;
      return;
    }
    evidence.headers.push({ ordinal, instant, id, ...(parent ? { parent } : {}), ...(fork ? { fork } : {}) });
    return;
  }

  const kind = envelope.type === "turn_context" ? "turn_context" : payload.type;
  if (!identifier(kind) || (kind === "turn_context" && envelope.type !== "turn_context")) {
    evidence.invalid = true;
    return;
  }
  if (kind === "token_count") {
    const instant = isoInstant(envelope.timestamp);
    const info = payload.info as Record<string, unknown> | null;
    const total = readCounters(info?.total_token_usage);
    const last = readCounters(info?.last_token_usage);
    if (!instant || !total || !last || last.totalTokens > total.totalTokens) {
      evidence.invalid = true;
      return;
    }
    // Fixed order from readCounters. Only numeric fields participate in identity.
    const signature = [...Object.values(total), ...Object.values(last)].join(",");
    evidence.ticks.push({ ordinal, instant, total: total.totalTokens, last: last.totalTokens, signature });
  } else if (kind === "turn_context" || kind === "task_started" || kind === "task_complete" || kind === "turn_aborted") {
    const instant = isoInstant(envelope.timestamp);
    if (!instant || !identifier(payload.turn_id)) {
      evidence.invalid = true;
      return;
    }
    evidence.markers.push({ ordinal, instant, kind, turnId: payload.turn_id });
  }
}
