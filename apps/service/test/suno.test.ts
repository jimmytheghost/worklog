import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "@agent-dashboard/storage";
import { expect, it, vi } from "vitest";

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
    store.save({ credits, share: true });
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
  const app = buildApp({ storage, sunoStore: store, sunoRequest: request, now: () => now,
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
    expect((await app.inject("/api/website")).json().sunoCredits).toEqual(expected);
    const sync = await app.inject({ method: "POST", url: "/api/sync" });
    expect(sync.json().suno.status).toBe("failed");
    expect(sync.body).not.toContain("PRIVATE");
    expect((await app.inject("/api/snapshot")).json().suno).toMatchObject({ status: "failed", credits: expected });
    expect((await post("action=save")).statusCode).toBe(303);
    expect((await app.inject("/api/website")).json().sunoCredits).toBeNull();
    expect((await post("action=disconnect")).statusCode).toBe(303);
    expect((await app.inject("/api/snapshot")).json().suno).toEqual({ status: "disconnected" });
    await expect(store.grant()).rejects.toThrow();
  } finally {
    await app.close();
    storage.close();
  }
});

it("coalesces concurrent refreshes, rotates the grant and respects sharing changes during a read", async () => {
  const store = memoryStore();
  store.save({ credits: sunoCredits(account, now), share: true });
  await store.authorize({ clientId: "example-client", refresh: "example" });
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: "example", refresh_token: "rotated" }))
    .mockResolvedValueOnce(Response.json({ ...account, monthly_usage: 2500 }));
  const accountSync = new SunoAccount(store, new ServiceEventHub(), () => now, request);
  const first = accountSync.sync();
  expect(accountSync.sync()).toBe(first);
  accountSync.setSharing(false);
  await first;
  expect(accountSync.snapshot.credits?.remaining).toBe(0);
  expect(accountSync.shared).toBeUndefined();
  expect((await store.grant()).refresh).toBe("rotated");
  accountSync.refreshIfIdle();
  expect(request).toHaveBeenCalledTimes(2);
});

it("clears the previous share and grant when saving a new account fails", async () => {
  const store = memoryStore();
  store.save({ credits: sunoCredits(account, now), share: true });
  store.save = () => { throw new Error("Cannot write"); };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ client_id: "new-client" }))
    .mockResolvedValueOnce(Response.json({ access_token: "example", refresh_token: "example" }))
    .mockResolvedValueOnce(Response.json({ credits_remaining: 90 }));
  const sync = new SunoAccount(store, new ServiceEventHub(), () => now, request);
  const { state } = await sync.start(false);
  await expect(sync.finish("example", state)).rejects.toThrow();
  expect(sync.shared).toBeUndefined();
  expect(sync.snapshot.credits).toBeUndefined();
  expect(store.read()).toBeUndefined();
  await expect(store.grant()).rejects.toThrow();
});

it("does not expose sharing controls or account readings from a secondary publisher", async () => {
  const store = memoryStore();
  store.save({ credits: sunoCredits(account, now), share: true });
  const storage = openStorage({ filename: ":memory:" });
  const app = buildApp({ storage, sunoStore: store, now: () => now, primaryPublisher: false,
    publish: async () => {}, sunoRequest: vi.fn<typeof fetch>() });
  try {
    const setup = await app.inject({ url: "/suno", headers: { host: "127.0.0.1:4317" } });
    expect(setup.statusCode).toBe(200);
    expect(setup.headers["referrer-policy"]).toBe("same-origin");
    expect(setup.body).not.toContain("checkbox");
    expect((await app.inject("/api/website")).json()).not.toHaveProperty("sunoCredits");
    expect((await app.inject("/api/snapshot")).json().suno.credits).toMatchObject(expected);
  } finally { await app.close(); storage.close(); }
});
