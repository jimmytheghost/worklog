import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "@agent-dashboard/storage";
import { expect, it, vi, onTestFinished } from "vitest";

import { buildApp } from "../src/app.js";
import { ServiceEventHub } from "../src/events.js";
import { localSunoStore, publicSuno, setupOrigin, SunoAccount, sunoCredits, type SunoStore } from "../src/suno.js";

const now = new Date("2026-12-15T00:00:00.000Z");
const renewal = "2027-01-03T16:30:00.000Z";
const account = {
  monthly_limit: 2500, monthly_usage: 1940, credits_remaining: 710,
  purchased_credits_remaining: 150, download_credits_remaining: 0, daily_credits_remaining: 0,
  visuals_credits_remaining: 8, renews_on: renewal, plan: { name: "Pro Plan", period: "month" },
  user_id: "PRIVATE", email: "PRIVATE", token: "PRIVATE",
};
const expected = { scope: "monthly", observedAt: now.toISOString(), remaining: 560, allowance: 2500, resetsAt: renewal };

it("keeps monthly, total and extra credits distinct and limits the public projection", () => {
  const credits = sunoCredits({ suno_account: account }, now);
  expect(credits).toEqual({ ...expected, totalRemaining: 710, monthlyUsed: 1940,
    purchasedRemaining: 150, downloadRemaining: 0, visualRemaining: 8, dailyRemaining: 0,
    plan: "Pro", renewsAt: renewal });
  expect(publicSuno(credits)).toEqual(expected);
  const zero = sunoCredits({ ...account, visuals_credits_remaining: 0, visual_credits_remaining: 8 }, now);
  expect(zero.visualRemaining).toBe(0);
  expect(publicSuno(zero)).toEqual(expected);
  for (const monthly_usage of [2500, 2600]) {
    expect(sunoCredits({ ...account, monthly_usage, credits_remaining: 50 }, now).remaining).toBe(0);
  }
  expect(sunoCredits({ ...account, monthly_usage: 0 }, now).remaining).toBe(2500);
});

it("does not convert annual renewal, missing counts or a combined balance to a monthly allowance", () => {
  const annual = { ...account, plan: { period: "year", name: "PRIVATE" } };
  const credits = sunoCredits(annual, now);
  expect(credits.resetsAt).toBeUndefined();
  expect(credits.renewsAt).toBe(renewal);
  expect(credits.plan).toBeUndefined();
  expect(sunoCredits({ ...annual, monthly_reset_at: renewal }, now).resetsAt).toBe(renewal);
  expect(sunoCredits({ ...account, renews_on: "2026-01-01T00:00:00Z" }, now).resetsAt).toBeUndefined();
  expect(sunoCredits({ credits_remaining: 0, monthly_limit: 2500 }, now)).toMatchObject({
    remaining: 0, scope: "balance", allowance: undefined,
  });
  for (const invalid of [-1, null, "0", true, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => sunoCredits({ credits_remaining: invalid }, now)).toThrow();
  }
});

it("estimates the subscription day in the reporting timezone without publishing billing information", () => {
  const annual = { ...account, plan: { period: "year" }, renews_on: "2027-07-12T02:00:00Z" };
  const estimate = (when: string) => sunoCredits(annual, new Date(when), "America/Denver");
  // The renewal is July 11 in Denver. Keep the target for the full local day.
  const credits = estimate("2026-12-19T00:00:00Z");
  expect(publicSuno(credits)).toEqual({ scope: "monthly", remaining: 560, allowance: 2500,
    observedAt: "2026-12-19T00:00:00.000Z", estimatedResetDate: "2027-01-11" });
  expect(credits.resetsAt).toBeUndefined();
  expect(estimate("2027-01-12T06:59:59Z").estimatedResetDate).toBe("2027-01-11");
  expect(estimate("2027-01-12T07:00:00Z").estimatedResetDate).toBe("2027-02-11");
  expect(estimate("2027-03-11T17:30:00Z").estimatedResetDate).toBe("2027-03-11");
  expect(sunoCredits(annual, now, "UTC").estimatedResetDate).toBe("2027-01-12");
  const official = sunoCredits({ ...annual, monthly_reset_at: renewal }, now);
  expect(official.resetsAt).toBe(renewal);
  expect(official.estimatedResetDate).toBeUndefined();
  expect(publicSuno({ ...official, estimatedResetDate: "2027-01-11" }).estimatedResetDate).toBeUndefined();
  for (const partial of [{ monthly_usage: null }, { renews_on: null }, { plan: {} }, { plan: { period: "month" } }]) {
    expect(sunoCredits({ ...annual, ...partial }, now).estimatedResetDate).toBeUndefined();
  }
});

it("clamps a late renewal day to a short month and returns to the original day in March", () => {
  const annual = { ...account, plan: { period: "year" }, renews_on: "2028-07-31T17:00:00Z" };
  const at = (day: string) => sunoCredits(annual, new Date(day + "T15:00:00Z")).estimatedResetDate;
  expect(at("2027-02-01")).toBe("2027-02-28");
  expect(at("2028-02-29")).toBe("2028-02-29");
  expect(at("2028-03-01")).toBe("2028-03-31");
});

const key = "a".repeat(64);
const identity = async () => key;
function ledger() {
  const storage = openStorage({ filename: ":memory:" });
  onTestFinished(() => storage.close());
  return storage;
}

function memoryStore(): SunoStore {
  let saved: ReturnType<SunoStore["read"]>;
  let grant: Awaited<ReturnType<SunoStore["grant"]>> | undefined;
  return {
    read: () => saved, save: value => { saved = value; }, clear: () => { saved = undefined; },
    async grant() { if (!grant) throw new Error("No grant"); return grant; },
    async authorize(next) { grant = next; }, async forget() { grant = undefined; },
  };
}

it("uses one replaceable cache, strips unrelated data, and clears it on disconnect", () => {
  const directory = mkdtempSync(join(tmpdir(), "worklog-test-"));
  try {
    const file = join(directory, "cache.json");
    const store = localSunoStore(file);
    const credits = { ...sunoCredits(account, now), email: "PRIVATE" };
    const reading = { ...credits, scope: "monthly" as const, allowance: 2500 };
    store.save({ credits, share: true, history: [reading] });
    expect(store.read()?.history).toEqual([expected]);
    store.save({ credits: { ...credits, remaining: 0 }, share: false });
    expect(readFileSync(file, "utf8")).not.toContain("PRIVATE");
    expect(store.read()?.credits.remaining).toBe(0);
    store.clear();
    expect(store.read()).toBeUndefined();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

it("checks sign-in state and browser origin, requests read access, and separates native and website fields", async () => {
  const store = memoryStore();
  const storage = openStorage({ filename: ":memory:" });
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ client_id: "example-client" }))
    .mockResolvedValueOnce(Response.json({ access_token: "PRIVATE", refresh_token: "PRIVATE" }))
    .mockResolvedValueOnce(Response.json(account))
    .mockResolvedValueOnce(new Response("PRIVATE", { status: 503 }));
  const app = buildApp({ storage, sunoStore: store, sunoRequest: request, sunoIdentity: identity, now: () => now,
    publish: async () => {}, primaryPublisher: true });
  const host = "127.0.0.1:4317";
  const post = (payload: string, origin = setupOrigin) => app.inject({ method: "POST", url: "/suno",
    headers: { host, origin, "content-type": "application/x-www-form-urlencoded" }, payload });
  try {
    expect((await app.inject("/suno")).statusCode).toBe(403);
    expect((await app.inject({ url: "/suno", headers: { host } })).body).toContain("Sign in with Suno");
    expect((await post("action=connect", "https://example.org")).statusCode).toBe(403);
    expect((await app.inject("/api/snapshot")).json().suno).toEqual({ status: "disconnected" });
    expect(request).not.toHaveBeenCalled();
    const start = await post("action=connect&share=yes");
    expect(start.statusCode).toBe(303);
    const url = new URL(start.headers.location!);
    expect(url.origin).toBe("https://studio-api-prod.suno.com");
    expect(url.searchParams.get("scope")).toBe("api:v0 profile:read offline_access");
    expect(url.searchParams.get("redirect_uri")).toBe(setupOrigin + "/suno/callback");
    const state = url.searchParams.get("state");
    const callback = (cookie: string) => app.inject({ url: "/suno/callback?code=example&state=" + state,
      headers: { host, cookie } });
    expect((await callback("worklog_suno=wrong")).statusCode).toBe(400);
    const cookie = String(start.headers["set-cookie"]).split(";")[0]!;
    expect((await callback(cookie)).statusCode).toBe(303);
    expect((await callback(cookie)).statusCode).toBe(502);
    const body = request.mock.calls[1]![1]!.body as URLSearchParams;
    const challenge = createHash("sha256").update(body.get("code_verifier")!).digest("base64url");
    expect(challenge).toBe(url.searchParams.get("code_challenge"));
    expect(request.mock.calls[2]![0]).toBe("https://api.suno.com/v0/account/usage");
    const snapshot = await app.inject("/api/snapshot");
    expect(snapshot.json().suno.credits.downloadRemaining).toBe(0);
    expect(snapshot.body).not.toContain("PRIVATE");
    expect((await app.inject("/api/website")).json()).toMatchObject({ sunoCredits: expected, sunoHistory: [expected] });
    const sync = await app.inject({ method: "POST", url: "/api/sync" });
    expect(sync.json().suno.status).toBe("failed");
    expect(sync.body).not.toContain("PRIVATE");
    expect((await app.inject("/api/snapshot")).json().suno).toMatchObject({ status: "failed", credits: expected });
    expect((await app.inject("/api/website")).json().sunoHistory).toEqual([expected]);
    expect((await post("action=save")).statusCode).toBe(303);
    const hidden = (await app.inject("/api/website")).json();
    expect(hidden.sunoCredits).toBeNull();
    expect(hidden).not.toHaveProperty("sunoHistory");
    expect((await post("action=disconnect")).statusCode).toBe(303);
    expect((await app.inject("/api/snapshot")).json().suno).toEqual({ status: "disconnected" });
    await expect(store.grant()).rejects.toThrow();
  } finally {
    await app.close();
    storage.close();
  }
});

it("extends a legacy shared reading with real endpoints, changes, resets and gaps across restarts", async () => {
  const store = memoryStore();
  const storage = ledger();
  store.save({ credits: sunoCredits(account, now), share: true });
  await store.authorize({ clientId: "example-client", refresh: "example" });
  const at = (minute: number) => new Date(now.getTime() + minute * 60_000);
  let time = now;
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ access_token: "example", expires_in: 86400 }));
  const sync = new SunoAccount(store, new ServiceEventHub(), () => time, storage, request, undefined, identity);
  const read = async (minute: number, payload: object = account) => {
    time = at(minute);
    request.mockResolvedValueOnce(Response.json(payload));
    expect((await sync.sync()).status).toBe("succeeded");
  };
  expect(sync.sharedHistory).toEqual([expected]);
  for (const minute of [0, 5, 10, 15, 20, 55]) await read(minute);
  const empty = { ...account, monthly_usage: 2500 };
  await read(56, empty);
  await read(57, empty);
  const reset = "2027-01-05T00:00:00.000Z";
  await read(58, { ...empty, monthly_reset_at: reset });
  await read(59, { credits_remaining: 4000 });
  expect(sync.shared?.scope).toBe("balance");
  const history = [
    ...[0, 15, 20, 55].map(t => ({ ...expected, observedAt: at(t).toISOString() })),
    ...[56, 57].map(t => ({ ...expected, remaining: 0, observedAt: at(t).toISOString() })),
    { ...expected, remaining: 0, observedAt: at(58).toISOString(), resetsAt: reset },
  ];
  expect(sync.sharedHistory).toEqual(history);
  const restored = new SunoAccount(store, new ServiceEventHub(), () => time, storage, request, undefined, identity);
  expect(restored.sharedHistory).toEqual(history);
  restored.setSharing(false);
  restored.setSharing(true);
  expect(restored.sharedHistory).toEqual(history);
  expect(storage.querySunoHistory(key)).toHaveLength(10);
  expect(store.read()).not.toHaveProperty("history");
});

it("starts a new public series on reconnect and removes it on disconnect", async () => {
  const store = memoryStore();
  const storage = ledger();
  store.save({ credits: sunoCredits(account, now), share: true });
  const later = new Date(now.getTime() + 60_000);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ client_id: "new-client" }))
    .mockResolvedValueOnce(Response.json({ access_token: "example", refresh_token: "example" }))
    .mockResolvedValueOnce(Response.json({ ...account, monthly_usage: 0 }));
  const sync = new SunoAccount(store, new ServiceEventHub(), () => later, storage, request, undefined, identity);
  const { state } = await sync.start(true);
  await sync.finish("example", state);
  expect(sync.sharedHistory).toEqual([{ ...expected, remaining: 2500, observedAt: later.toISOString() }]);
  await sync.disconnect();
  expect(sync.sharedHistory).toBeUndefined();
  expect(store.read()).toBeUndefined();
});

it("coalesces concurrent refreshes, rotates the grant and respects sharing changes during a read", async () => {
  const store = memoryStore();
  const storage = ledger();
  store.save({ credits: sunoCredits(account, now), share: true });
  await store.authorize({ clientId: "example-client", refresh: "example" });
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: "example", refresh_token: "rotated" }))
    .mockResolvedValueOnce(Response.json({ ...account, monthly_usage: 2500 }));
  const accountSync = new SunoAccount(store, new ServiceEventHub(), () => now, storage, request, undefined, identity);
  const first = accountSync.sync();
  expect(accountSync.sync()).toBe(first);
  accountSync.setSharing(false);
  await first;
  expect(accountSync.snapshot.credits?.remaining).toBe(0);
  expect(accountSync.shared).toBeUndefined();
  expect(accountSync.sharedHistory).toBeUndefined();
  expect(store.read()?.history).toBeUndefined();
  expect((await store.grant()).refresh).toBe("rotated");
  accountSync.refreshIfIdle();
  expect(request).toHaveBeenCalledTimes(2);
});

it("clears the previous share and grant when saving a new account fails", async () => {
  const store = memoryStore();
  const storage = ledger();
  store.save({ credits: sunoCredits(account, now), share: true });
  store.save = () => { throw new Error("Cannot write"); };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ client_id: "new-client" }))
    .mockResolvedValueOnce(Response.json({ access_token: "example", refresh_token: "example" }))
    .mockResolvedValueOnce(Response.json({ credits_remaining: 90 }));
  const sync = new SunoAccount(store, new ServiceEventHub(), () => now, storage, request, undefined, identity);
  const { state } = await sync.start(false);
  await expect(sync.finish("example", state)).rejects.toThrow();
  expect(sync.shared).toBeUndefined();
  expect(sync.snapshot.credits).toBeUndefined();
  expect(store.read()).toBeUndefined();
  await expect(store.grant()).rejects.toThrow();
});

it("offers verified secondary readings to the enrolled publisher with separate private proof", async () => {
  const store = memoryStore();
  store.save({ credits: sunoCredits(account, now), share: true, accountKey: key });
  const storage = openStorage({ filename: ":memory:" });
  const app = buildApp({ storage, sunoStore: store, now: () => now, primaryPublisher: false,
    publish: async () => {}, sunoRequest: vi.fn<typeof fetch>() });
  try {
    const setup = await app.inject({ url: "/suno", headers: { host: "127.0.0.1:4317" } });
    expect(setup.statusCode).toBe(200);
    expect(setup.headers["referrer-policy"]).toBe("same-origin");
    expect(setup.body).toContain("checkbox");
    const report = (await app.inject("/api/website")).json();
    expect(report.sunoCredits).toEqual(expected);
    expect(report.sunoHistory).toEqual([expected]);
    expect(JSON.stringify(report)).not.toContain(key);
    const proof = (await app.inject("/api/website/suno-binding")).json();
    expect(proof).toEqual({ binding: expect.stringMatching(/^[a-f0-9]{64}$/), observedAt: now.toISOString() });
    expect(proof.binding).not.toBe(key);
    expect(JSON.stringify(report)).not.toContain(proof.binding);
    expect((await app.inject("/api/snapshot")).json().suno.credits).toMatchObject(expected);
  } finally { await app.close(); storage.close(); }
});

it("maintains private cycles across disconnect, same-account sign-in and account changes without backpublishing", async () => {
  const storage = ledger(), store = memoryStore();
  let time = now, active = key, used = 2400;
  const request = vi.fn<typeof fetch>(async url => {
    if (String(url).endsWith("/register/")) return Response.json({ client_id: "synthetic" });
    if (String(url).endsWith("/token/")) return Response.json({ access_token: "synthetic", refresh_token: "synthetic" });
    return Response.json({ ...account, monthly_usage: used,
      monthly_reset_at: time < new Date(renewal) ? renewal : "2027-02-03T16:30:00Z" });
  });
  const connect = () => new SunoAccount(store, new ServiceEventHub(), () => time, storage, request,
    undefined, async () => active);
  let accountSync = connect();
  const signIn = async () => {
    const { state } = await accountSync.start(true);
    await accountSync.finish("example", state);
  };
  await signIn();
  const proof = accountSync.binding;
  accountSync.setSharing(false);
  time = new Date("2027-01-03T16:29:00Z");
  used = 2499;
  await accountSync.sync();
  expect(accountSync.binding).toBeNull();
  expect(accountSync.sharedHistory).toBeUndefined();
  expect(accountSync.snapshot.cycles?.[0]?.used).toBe(2499);
  await accountSync.disconnect();
  expect(accountSync.snapshot.cycles).toBeUndefined();
  accountSync = connect();
  time = new Date("2027-01-03T16:31:00Z");
  used = 20;
  await signIn();
  expect(accountSync.binding?.binding).toBe(proof?.binding);
  expect(accountSync.snapshot.cycles).toMatchObject([
    {used:20, readings:1, refill:true}, {used:2499, readings:2, refill:false},
  ]);
  expect(accountSync.sharedHistory?.map(row => row.remaining)).toEqual([100,2480]);
  expect(JSON.stringify(accountSync.sharedHistory)).not.toMatch(/monthlyUsed|shared|accountKey|plan/);
  active = "b".repeat(64);
  await signIn();
  expect(accountSync.binding?.binding).not.toBe(proof?.binding);
  expect(accountSync.snapshot.cycles).toHaveLength(1);
  expect(accountSync.sharedHistory).toHaveLength(1);
  expect(storage.querySunoHistory(key)).toHaveLength(3);
  expect(JSON.stringify(accountSync.snapshot)).not.toContain(active);
  await accountSync.close();
});

it("rejects unexpected identity changes on silent refresh and preserves the last verified account", async () => {
  const store = memoryStore(), storage = ledger();
  store.save({ accountKey: key, credits: sunoCredits(account, now), share: true });
  await store.authorize({ clientId: "example-client", refresh: "example" });
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ access_token: "synthetic" }));
  const sync = new SunoAccount(store, new ServiceEventHub(), () => now, storage, request, undefined, async () => "b".repeat(64));
  expect((await sync.sync()).status).toBe("failed");
  expect(request).toHaveBeenCalledTimes(1);
  expect(sync.shared).toEqual(expected);
  expect(storage.querySunoHistory("b".repeat(64))).toEqual([]);
  await sync.close();
});

it("refreshes in the background without an open app, retries a failed read and stops on shutdown", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(now);
  const store = memoryStore(), storage = ledger();
  store.save({ accountKey: key, credits: sunoCredits(account, now), share: false });
  await store.authorize({ clientId: "example-client", refresh: "example" });
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: "example", expires_in: 3600 }))
    .mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json(account))
    .mockResolvedValueOnce(Response.json({ ...account, monthly_usage: 2000 }));
  const app = buildApp({ storage, sunoStore: store, sunoRequest: request, sunoIdentity: identity,
    sunoSyncIntervalMs: 300000 });
  try {
    await app.ready();
    await vi.advanceTimersByTimeAsync(100);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30000);
    expect(request).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(270000);
    expect(request).toHaveBeenCalledTimes(4);
    expect(storage.querySunoHistory(key).at(-1)?.monthlyUsed).toBe(2000);
    expect(storage.querySunoHistory(key,true)).toEqual([]);
    await app.close();
    await vi.advanceTimersByTimeAsync(600000);
    expect(request).toHaveBeenCalledTimes(4);
  } finally { vi.useRealTimers(); await app.close(); }
});

it("does not treat a cache read error as an instruction to withdraw published readings", async () => {
  const store = memoryStore();
  store.read = () => { throw new Error("unreadable"); };
  const app = buildApp({ storage: ledger(), sunoStore: store, primaryPublisher: true, publish: async () => {} });
  try {
    expect((await app.inject("/api/snapshot")).json().suno.status).toBe("failed");
    const projection = (await app.inject("/api/website")).json();
    expect(projection.sunoUnavailable).toBe(true);
    expect(projection).not.toHaveProperty("sunoCredits");
  } finally { await app.close(); }
});
