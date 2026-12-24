import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RolloutEvidence } from "../src/rollout-evidence.js";
import { readRolloutMetadata } from "../src/rollout.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

const start = "2026-09-10T00:00:00.000Z";
const instant = "2026-09-10T00:00:01.000Z";
const secret = "EXCLUDED_SYNTHETIC_CONTENT";
const header = { type: "session_meta", timestamp: instant, payload: {
  id: "child", timestamp: start, parent_thread_id: "parent", forked_from_id: "parent", base_instructions: secret,
} };
const marker = (type: string) => ({ type: "event_msg", timestamp: instant, payload: { type, turn_id: "turn", text: secret } });
const counters = {
  input_tokens: 4, cached_input_tokens: 2, cache_write_input_tokens: 0,
  output_tokens: 3, reasoning_output_tokens: 1, total_tokens: 7,
};
function tick(last: object = counters, total: object = counters) {
  return { type: "event_msg", timestamp: instant, payload: {
    type: "token_count", info: { last_token_usage: last, total_token_usage: total, private: secret },
  } };
}

async function fixture(records: unknown[], archive = false) {
  const root = await mkdtemp(join(tmpdir(), "rollout-evidence-"));
  roots.push(root);
  const path = join(root, archive ? "fixture.jsonl.zst" : "fixture.jsonl");
  const data = records.map(row => typeof row === "string" ? row : JSON.stringify(row)).join("\r\n");
  await writeFile(path, archive ? zstdCompressSync(data) : data);
  return path;
}

describe("optional rollout evidence", () => {
  it.each([false, true])("keeps physical ordinals across foreign sections and ignored rows (archive=%s)", async archive => {
    const file = await fixture([
      header, "", tick(),
      { type: "session_meta", timestamp: instant, payload: { id: "parent", timestamp: start, parent_thread_id: null } },
      { type: "response_item", payload: { content: secret } },
      marker("task_started"),
      { type: "turn_context", timestamp: instant, payload: { turn_id: "turn", instructions: secret } },
      tick({ ...counters, cached_input_tokens: 1 }),
      marker("turn_aborted"), marker("task_complete"),
    ], archive);
    const proof = vi.fn<(data: RolloutEvidence) => void>();
    const metadata = await readRolloutMetadata(file, "child", start, proof);
    expect(metadata).toEqual(await readRolloutMetadata(file, "child", start));
    expect(metadata.tokenBuckets).toEqual([{ instant: start, tokens: 7, partial: false }]);
    expect(metadata.terminalStatus).toBeUndefined();
    expect(metadata).not.toHaveProperty("ticks");
    expect(proof).toHaveBeenCalledTimes(1);
    const evidence = proof.mock.calls[0]![0];
    expect(evidence).toEqual({
      invalid: false,
      headers: [
        { ordinal: 0, instant: start, id: "child", parent: "parent", fork: "parent" },
        { ordinal: 3, instant: start, id: "parent" },
      ],
      markers: [
        { ordinal: 5, instant, kind: "task_started", turnId: "turn" },
        { ordinal: 6, instant, kind: "turn_context", turnId: "turn" },
        { ordinal: 8, instant, kind: "turn_aborted", turnId: "turn" },
        { ordinal: 9, instant, kind: "task_complete", turnId: "turn" },
      ],
      ticks: [
        { ordinal: 2, instant, total: 7, last: 7, signature: expect.any(String) },
        { ordinal: 7, instant, total: 7, last: 7, signature: expect.any(String) },
      ],
    });
    expect(evidence.ticks[0]!.signature).not.toEqual(evidence.ticks[1]!.signature);
    expect(JSON.stringify([metadata, evidence])).not.toContain(secret);
  });

  it.each([false, true])("streams past large replay rows without consuming nested metadata (archive=%s)", async archive => {
    const payload = { history: [header, tick()], text: "雪".repeat(1_500_000) };
    const file = await fixture([
      header, { timestamp: instant, ordinal: 1, type: "compacted", payload },
      { type: "response_item", payload },
      { timestamp: instant, ordinal: 3, type: "event_msg", payload: { type: "item_completed", ...payload } },
      marker("task_started"), tick(),
    ], archive);
    const proof = vi.fn<(data: RolloutEvidence) => void>();
    const metadata = await readRolloutMetadata(file, "child", start, proof);
    expect(metadata.latestTokenObservation?.lineNumber).toBe(6);
    expect(metadata.tokenBuckets).toEqual([{ instant: start, tokens: 7, partial: false }]);
    expect(proof.mock.calls[0]![0]).toMatchObject({
      invalid: false, headers: [{ ordinal: 0 }], markers: [{ ordinal: 4 }], ticks: [{ ordinal: 5 }],
    });
  });

  it("preserves split CRLF, standalone CR and multibyte session metadata across chunks", async () => {
    const id = "child雪";
    const row = JSON.stringify({ ...header, payload: { ...header.payload, id } });
    const padding = " ".repeat(65534 - Buffer.byteLength(row.slice(0, row.indexOf("雪"))));
    const file = await fixture([" ".repeat(65535), padding + row + "\r" + JSON.stringify(tick())]);
    const metadata = await readRolloutMetadata(file, id, start);
    expect(metadata.latestTokenObservation?.lineNumber).toBe(3);
    expect(metadata.parentSessionId).toBe("parent");
  });

  it.each([false, true])("rejects unclassifiable oversized records without leaking evidence (archive=%s)", async archive => {
    const file = await fixture([header, { payload: { type: "compacted", text: "x".repeat(4 * 1024 * 1024) },
      type: "session_meta" }, tick()], archive);
    const proof = vi.fn();
    await expect(readRolloutMetadata(file, "child", start, proof)).rejects.toThrow(/Oversized rollout metadata/);
    expect(proof).not.toHaveBeenCalled();
  });

  it("keeps signatures stable across input ordering and ignores extra fields", async () => {
    const reordered = Object.fromEntries(Object.entries(counters).reverse());
    const file = await fixture([header, tick(), tick({ ...reordered, extra: secret }, reordered)]);
    const proof = vi.fn<(data: RolloutEvidence) => void>();
    await readRolloutMetadata(file, "child", start, proof);
    const { ticks, invalid } = proof.mock.calls[0]![0];
    expect(invalid).toBe(false);
    expect(ticks[0]!.signature).toEqual(ticks[1]!.signature);
    expect(ticks[0]!.signature).not.toContain(secret);
  });

  it.each([
    ["missing header time", { type: "session_meta", payload: { id: "child" } }],
    ["missing header ID", { type: "session_meta", payload: { timestamp: start } }],
    ["malformed context", '{"type":"turn_context",'],
    ["malformed event", '{"type":"event_msg",'],
    ["context in an event message", marker("turn_context")],
    ["missing context ID", { type: "turn_context", timestamp: start, payload: {} }],
    ["missing marker ID", { type: "event_msg", timestamp: start, payload: { type: "task_started" } }],
    ["bad timestamp", { ...marker("task_complete"), timestamp: "unknown" }],
    ["missing last counter", tick({ ...counters, cache_write_input_tokens: undefined })],
    ["negative total counter", tick(counters, { ...counters, cached_input_tokens: -1 })],
    ["unsafe number", tick({ ...counters, total_tokens: Number.MAX_SAFE_INTEGER + 1 })],
  ] as const)("marks %s invalid without changing ordinary collection", async (_, row) => {
    const file = await fixture([header, row, tick()]);
    const proof = vi.fn<(data: RolloutEvidence) => void>();
    const metadata = await readRolloutMetadata(file, "child", start, proof);
    expect(metadata).toEqual(await readRolloutMetadata(file, "child", start));
    expect(proof).toHaveBeenCalledWith(expect.objectContaining({ invalid: true }));
  });

  it("never exposes evidence from a rejected archive", async () => {
    const file = await fixture([header, tick()], true);
    const proof = vi.fn();
    await expect(readRolloutMetadata(file, "other", start, proof)).rejects.toThrow(/indexed session/);
    expect(proof).not.toHaveBeenCalled();
  });
});
