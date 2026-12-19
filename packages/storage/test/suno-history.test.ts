import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStorage, type Storage, type SunoReading } from "../src/index.js";

const account = "a".repeat(64);
const other = "b".repeat(64);
const at = (minute: number) => new Date(Date.UTC(2026, 10, 30, 23, minute)).toISOString();
const reading = (minute: number, changes: Partial<SunoReading> = {}): SunoReading => ({
  scope: "monthly", observedAt: at(minute), remaining: 120, allowance: 150,
  monthlyUsed: 30, estimatedResetDate: "2026-12-01", shared: true, ...changes,
});

describe("durable Suno observations", () => {
  let storage: Storage;
  beforeEach(() => { storage = openStorage({ filename: ":memory:" }); });
  afterEach(() => { storage.close(); });

  it("migrates the previous ledger without changing existing data and survives a restart", () => {
    const dir = mkdtempSync(join(tmpdir(), "worklog-suno-test-"));
    const filename = join(dir, "ledger.sqlite");
    const migrationsFolder = join(dir, "previous");
    try {
      cpSync(new URL("../drizzle", import.meta.url), migrationsFolder, { recursive: true });
      const journal = join(migrationsFolder, "meta", "_journal.json");
      const old = JSON.parse(readFileSync(journal, "utf8"));
      old.entries = old.entries.filter((entry: { idx: number }) => entry.idx < 6);
      writeFileSync(journal, JSON.stringify(old));
      storage.close();
      storage = openStorage({ filename, migrationsFolder });
      storage.upsertSource({ id: "test", system: "codex_account", immutableSourceId: "test" });
      storage.sqlite.prepare("INSERT INTO codex_allowance_history VALUES (?, ?, ?, ?, ?, ?)")
        .run("test", at(0), 60, 77, at(60), at(15));
      storage.close();

      storage = openStorage({ filename });
      expect(storage.querySunoHistory(account)).toEqual([]);
      const credits = [reading(0), reading(5, { remaining: 0, monthlyUsed: 155 })];
      storage.recordSuno(account, credits);
      storage.close();
      storage = openStorage({ filename });
      expect(storage.sqlite.pragma("quick_check", { simple: true })).toBe("ok");
      expect(storage.sqlite.prepare("SELECT * FROM codex_allowance_history").get()).toEqual({
        source_id: "test", observed_at: at(0), duration_minutes: 60,
        remaining_percent: 77, resets_at: at(60), through_at: at(15),
      });
      expect(storage.querySunoHistory(account)).toEqual(credits);
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("deduplicates imports, retains the richer reading and isolates accounts", () => {
    const legacy = reading(0, { monthlyUsed: undefined, observedAt: at(0).replace(".000Z", "Z") });
    const full = { ...reading(0), extraField: "EXCLUDED" };
    storage.recordSuno(account, [reading(5), legacy, full, legacy]);
    storage.recordSuno(account, [legacy, reading(5, { remaining: 99, monthlyUsed: 51 })]);
    storage.recordSuno(other, [reading(0, { remaining: 0, monthlyUsed: 150 })]);
    expect(storage.querySunoHistory(account)).toEqual([reading(0), reading(5)]);
    expect(storage.querySunoHistory(other)).toEqual([reading(0, { remaining: 0, monthlyUsed: 150 })]);
    expect(storage.sqlite.serialize().includes("EXCLUDED")).toBe(false);
    const confirmed = reading(0, { estimatedResetDate: undefined, resetsAt: at(60) });
    storage.recordSuno(account, [confirmed, legacy]);
    expect(storage.querySunoHistory(account)[0]).toEqual(confirmed);
  });

  it("keeps all underlying observations, reducing only contiguous identical shared observations", () => {
    const balance: SunoReading = { scope: "balance", remaining: 120, observedAt: at(53), shared: true };
    const readings = [
      ...[0, 5, 10, 15, 16, 51].map(t => reading(t)),
      reading(52, { shared: false }), balance, reading(54), reading(55, { shared: false }),
      reading(56), reading(57), reading(58), reading(59, { remaining: 0, monthlyUsed: 150 }),
      reading(60, { remaining: 150, monthlyUsed: 0, estimatedResetDate: "2027-01-01" }),
    ];
    storage.recordSuno(account, readings.toReversed());
    storage.recordSuno(account, [reading(52), reading(55)]);
    expect(storage.querySunoHistory(account)).toEqual(readings);
    const shared = storage.querySunoHistory(account, true);
    expect(shared.map(r => r.observedAt)).toEqual([0, 15, 16, 51, 53, 54, 56, 58, 59, 60].map(at));
    expect(shared.every(r => r.shared)).toBe(true);
    expect(shared.find(r => r.scope === "balance")).toEqual(balance);
    expect(shared.at(-1)?.monthlyUsed).toBe(0);
  });

  it("adopts an isolated legacy history atomically and tolerates replay", () => {
    storage.recordSuno(other, [reading(0, { shared: false }), reading(5, { monthlyUsed: undefined })]);
    storage.recordSuno(account, [reading(5), reading(10)]);
    storage.rekeySuno(other, account);
    storage.rekeySuno(other, account);
    storage.rekeySuno(account, account);
    expect(storage.querySunoHistory(other)).toEqual([]);
    expect(storage.querySunoHistory(account)).toEqual([reading(0, { shared: false }), reading(5), reading(10)]);
    expect(storage.querySunoHistory(account, true)).toEqual([reading(5), reading(10)]);
  });

  it("preserves both histories on a conflicting legacy import", () => {
    const privateSample = reading(10, { shared: false });
    storage.recordSuno(other, [reading(5), privateSample]);
    storage.recordSuno(account, [reading(10)]);
    expect(() => storage.rekeySuno(other, account)).toThrow();
    expect(storage.querySunoHistory(other)).toEqual([reading(5), privateSample]);
    expect(storage.querySunoHistory(account)).toEqual([reading(10)]);
  });

  it("rejects malformed or impossible rows without a partial import", () => {
    expect(() => storage.recordSuno("not-a-digest", [reading(0)])).toThrow();
    for (const changes of [
      { observedAt: "2026-02-30T00:00:00Z" }, { allowance: 0 }, { allowance: undefined },
      { remaining: 151 }, { remaining: -1 }, { monthlyUsed: -1 }, { monthlyUsed: Infinity },
      { estimatedResetDate: "2026-11-31" }, { resetsAt: at(0), estimatedResetDate: undefined },
      { scope: "balance" as const }, { allowance: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      expect(() => storage.recordSuno(account, [reading(0), reading(1, changes)])).toThrow();
      expect(storage.querySunoHistory(account)).toEqual([]);
    }
  });
});
