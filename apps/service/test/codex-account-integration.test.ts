import { CodexAccountCollectorError } from "@agent-dashboard/collector-codex";
import type { CodexAccountUsageSnapshot } from "@agent-dashboard/domain";
import { openStorage, type Storage } from "@agent-dashboard/storage";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../src/app.js";

const observedAt = "2026-09-01T12:00:00.000Z";
const apps: ReturnType<typeof buildApp>[] = [];
const stores: Storage[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  for (const storage of stores.splice(0)) storage.close();
});

function accountSnapshot(): CodexAccountUsageSnapshot {
  return {
    sourceInstanceId: "a".repeat(64),
    observedAt,
    planType: "pro",
    rateLimits: [{
      limitId: "codex",
      limitName: null,
      planType: "pro",
      primary: { usedPercent: 44, windowDurationMinutes: 10080, resetsAt: "2026-09-07T02:28:17.000Z" },
      secondary: null,
      credits: { hasCredits: false, unlimited: false, balance: "0" },
      individualLimit: null,
      spendControlReached: false,
      rateLimitReachedType: null,
    }],
    bankedResetCount: 1,
    credits: { hasCredits: false, unlimited: false, balance: "0" },
    tokenUsage: {
      lifetimeTokens: 1_234_567,
      peakDailyTokens: 45_678,
      longestRunningTurnSeconds: 540,
      currentStreakDays: 8,
      longestStreakDays: 14,
      daily: [{ date: "2026-09-01", tokens: 12_345 }],
    },
  };
}

describe("Codex account usage integration", () => {
  it("syncs and serves remaining usage, account tokens, credits, and banked resets", async () => {
    const storage = openStorage({ filename: ":memory:" });
    stores.push(storage);
    const app = buildApp({
      storage,
      codexAccountCollector: { collect: async () => accountSnapshot() },
      fixtureMode: false,
      now: () => new Date(observedAt),
    });
    apps.push(app);

    const sync = await app.inject({ method: "POST", url: "/api/sync/codex" });
    const snapshot = (await app.inject({ method: "GET", url: "/api/snapshot" })).json();

    expect(sync.statusCode).toBe(200);
    expect(sync.json()).toMatchObject({ status: "succeeded", limits: 1, bankedResetCount: 1 });
    expect(snapshot.codexAccount).toMatchObject({
      planType: "pro",
      bankedResetCount: 1,
      credits: { balance: "0" },
      tokenUsage: { lifetimeTokens: 1_234_567 },
      rateLimits: [{ primary: { usedPercent: 44 } }],
    });
    expect(snapshot.sources).toContainEqual(expect.objectContaining({
      sourceSystem: "codex_account",
      status: "connected",
    }));
    expect(JSON.stringify(snapshot)).not.toContain("sourceInstanceId");
  });

  it("preserves the last successful snapshot when a later refresh fails", async () => {
    const storage = openStorage({ filename: ":memory:" });
    stores.push(storage);
    let calls = 0;
    const app = buildApp({
      storage,
      codexAccountCollector: {
        collect: async () => {
          calls += 1;
          if (calls === 1) return accountSnapshot();
          throw new CodexAccountCollectorError("protocol_error", "PRIVATE backend details");
        },
      },
      fixtureMode: false,
      now: () => new Date(observedAt),
    });
    apps.push(app);

    await app.inject({ method: "POST", url: "/api/sync/codex" });
    const failed = await app.inject({ method: "POST", url: "/api/sync/codex" });
    const snapshot = (await app.inject({ method: "GET", url: "/api/snapshot" })).json();

    expect(failed.statusCode).toBe(503);
    expect(failed.json()).toMatchObject({
      error: { code: "protocol_error", message: "Codex account usage is unavailable from this CLI version" },
    });
    expect(failed.body).not.toContain("PRIVATE");
    expect(snapshot.codexAccount.bankedResetCount).toBe(1);
  });
});

it("keeps pairing private and reports corrected account dates independently of the local ledger", async () => {
  const db = openStorage({ filename: ":memory:" });
  stores.push(db);
  const source = accountSnapshot();
  source.pairingEligible = true;
  source.tokenUsage.daily = [
    { date: "2026-01-25", tokens: 0 }, { date: "2026-02-30", tokens: 1 },
    { date: "2026-05-05", tokens: 1 }, { date: "2026-05-05", tokens: 2 },
    { date: "2026-05-06", tokens: -1 }, { date: "2026-09-01", tokens: 105 },
  ];
  const app = buildApp({ storage: db, codexAccountCollector: { collect: async () => source },
    fixtureMode: false, now: () => new Date(observedAt) });
  apps.push(app);
  const get = async (url: string) => (await app.inject({ method: "GET", url })).json();
  expect(await get("/api/website/account-binding")).toEqual({ binding: null, observedAt: null });
  await app.inject({ method: "POST", url: "/api/sync/codex" });
  const binding = await get("/api/website/account-binding");
  expect(binding.binding).toMatch(/^[a-f0-9]{64}$/);
  const feed = await get("/api/website");
  expect(feed.accountTokens).toEqual({ observedAt, lifetimeTokens: 1_234_567, peakDailyTokens: 45_678,
    currentStreakDays: 8, longestStreakDays: 14,
    daily: [{ date: "2026-01-25", tokens: 0 }, { date: "2026-09-01", tokens: 105 }] });
  expect(feed.months.at(-1).month).toBe("2026-01");
  expect(feed.months[0].tokenDays).toEqual([]);
  expect(JSON.stringify(feed)).not.toMatch(/sourceInstance|pairingEligible|credits|bankedResetCount|planType|longestRunningTurnSeconds/);
  expect(JSON.stringify(feed)).not.toContain(binding.binding);
});

it("refreshes an enrolled machine after idle without starting duplicate account syncs on app open", async () => {
  const storage = openStorage({ filename: ":memory:" });
  stores.push(storage);
  let reads = 0;
  let instant = Date.parse(observedAt);
  const app = buildApp({
    storage, codexSyncIntervalMs: 300000, publish: async () => {},
    codexAccountCollector: { collect: async () => {
      reads++;
      return { ...accountSnapshot(), observedAt: new Date(instant).toISOString() };
    } },
    now: () => new Date(instant),
  });
  apps.push(app);
  const open = () => app.inject({ method: "GET", url: "/api/snapshot" });
  await open();
  await open();
  expect(reads).toBe(1);
  instant += 3_600_000;
  await open();
  await open();
  expect(reads).toBe(2);
});

it("delivers an account sync from the real service route to the enrolled publisher", async () => {
  const storage = openStorage({ filename: ":memory:" });
  stores.push(storage);
  const publish = vi.fn(async () => {});
  const app = buildApp({ storage, publish, codexAccountCollector: { collect: async () => accountSnapshot() },
    now: () => new Date(observedAt) });
  apps.push(app);
  const response = await app.inject({ method: "POST", url: "/api/sync/codex" });
  expect(response.statusCode).toBe(200);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1), { timeout: 3500 });
});

it("publishes only a window marker for a confirmed banked gain, never the count or a later correction", async () => {
  const storage = openStorage({ filename: ":memory:" });
  stores.push(storage);
  let current = accountSnapshot();
  const app = buildApp({
    storage, codexAccountCollector: { collect: async () => current }, fixtureMode: false,
    now: () => new Date(current.observedAt),
  });
  apps.push(app);
  for (const [minute, bankedResetCount, usedPercent] of [[0, 1, 44], [5, 0, 2], [10, 0, 0]] as const) {
    current = { ...accountSnapshot(), bankedResetCount,
      observedAt: new Date(Date.parse(observedAt) + minute * 60_000).toISOString() };
    current.rateLimits[0]!.primary!.usedPercent = usedPercent;
    expect((await app.inject({ method: "POST", url: "/api/sync/codex" })).statusCode).toBe(200);
  }
  const feed = (await app.inject({ method: "GET", url: "/api/website" })).json();
  expect(feed.usageHistory.map((sample: { windows: { bankedResetUsed?: true }[] }) =>
    sample.windows[0]?.bankedResetUsed)).toEqual([undefined, true, undefined]);
  expect(JSON.stringify(feed)).not.toMatch(/bankedResetCount|available_count|confirmed_at|previous_start|sourceInstanceId/);
});
