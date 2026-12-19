import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { DEFAULT_TIME_ZONE, localDateForInstant } from "@agent-dashboard/domain";
import { z } from "zod";
import type { Storage, SunoReading } from "@agent-dashboard/storage";
import { sunoCycles } from "../../website/src/suno-cycles.js";
import { sunoIdentity } from "./suno-identity.js";
import type { ServiceEventHub } from "./events.js";

const origin = "https://api.suno.com";
const oauth = "https://studio-api-prod.suno.com/api/v2/external/oauth/";
const scope = "api:v0 profile:read offline_access";
export const setupOrigin = "http://127.0.0.1:4317";
const redirect = setupOrigin + "/suno/callback";
const count = z.number().int().nonnegative().safe();
const instant = z.iso.datetime();
const planName = z.enum(["Free", "Basic", "Pro", "Premier", "Platinum"]);
const creditFields = z.object({
  scope: z.enum(["monthly", "balance"]),
  remaining: count,
  observedAt: instant,
  allowance: count.positive().optional(),
  resetsAt: instant.optional(),
  estimatedResetDate: z.iso.date().optional(),
  monthlyUsed: count.optional(),
  totalRemaining: count.optional(),
  downloadRemaining: count.optional(),
  visualRemaining: count.optional(),
  purchasedRemaining: count.optional(),
  dailyRemaining: count.optional(),
  plan: planName.optional(),
  renewsAt: instant.optional(),
});
const creditsSchema = creditFields.refine(c => c.scope === "monthly"
  ? c.allowance !== undefined && c.remaining <= c.allowance
  : c.allowance === undefined && c.resetsAt === undefined && c.estimatedResetDate === undefined);
type Credits = z.infer<typeof creditsSchema>;
const readingSchema = creditFields.pick({ remaining: true, observedAt: true, resetsAt: true, estimatedResetDate: true })
  .extend({ scope: z.literal("monthly"), allowance: count.positive() })
  .refine(c => c.remaining <= c.allowance);
const cacheSchema = z.object({
  credits: creditsSchema, share: z.boolean(), sharedAtCheck: z.boolean().optional(),
  accountKey: z.string().regex(/^[a-f0-9]{64}$/).optional(), provisional: z.boolean().optional(),
  history: readingSchema.array().optional(), // pre-ledger upgrade only
});
type Cache = z.infer<typeof cacheSchema>;
const grantSchema = z.object({ clientId: z.string().min(1), refresh: z.string().min(1) });
type Grant = z.infer<typeof grantSchema>;

function futureInstant(value: unknown, now: Date) {
  const parsed = z.iso.datetime({ offset: true }).safeParse(value);
  if (parsed.success && Date.parse(parsed.data) > now.getTime()) return new Date(parsed.data).toISOString();
}

// Count down to a calendar date, never to an invented hour. Keep the target
// through that entire local day. A short month uses its last calendar day.
function estimatedResetDate(now: Date, renewal: string, timeZone: string) {
  const today = localDateForInstant(now, timeZone);
  const day = Number(localDateForInstant(renewal, timeZone).slice(-2));
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const target = (index: number) => {
    const last = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, index, Math.min(day, last))).toISOString().slice(0, 10);
  };
  const candidate = target(month);
  return candidate >= today ? candidate : target(month + 1);
}

// The spendable balance may include daily and purchased credits. Neither is
// evidence of how much of the monthly allocation has been used.
export function sunoCredits(payload: unknown, now: Date, timeZone = DEFAULT_TIME_ZONE): Credits {
  const object = z.record(z.string(), z.unknown());
  const root = object.parse(payload);
  const row = root.suno_account === undefined ? root : object.parse(root.suno_account);
  const plan = object.safeParse(row.plan).data;
  const name = typeof plan?.name === "string" ? plan.name.replace(/ Plan$/i, "") : undefined;
  const limit = count.positive().safeParse(row.monthly_limit).data;
  const used = count.safeParse(row.monthly_usage).data;
  const balance = count.safeParse(row.credits_remaining).data;
  const renewal = futureInstant(row.renews_on, now);
  const monthly = limit !== undefined && used !== undefined;
  const resetsAt = monthly ? futureInstant(row.monthly_reset_at, now) ??
    (plan?.period === "month" ? renewal : undefined) : undefined;
  const annual = plan?.period === "year" || plan?.period === "annual" || plan?.period === "yearly";
  return creditsSchema.parse({
    scope: monthly ? "monthly" : "balance",
    remaining: monthly ? Math.max(0, limit - used) : balance,
    observedAt: now.toISOString(),
    allowance: monthly ? limit : undefined,
    monthlyUsed: used,
    totalRemaining: balance,
    downloadRemaining: count.safeParse(row.download_credits_remaining).data,
    visualRemaining: count.safeParse(row.visuals_credits_remaining ?? row.visual_credits_remaining).data,
    purchasedRemaining: count.safeParse(row.purchased_credits_remaining).data,
    dailyRemaining: count.safeParse(row.daily_credits_remaining).data,
    plan: planName.safeParse(name).data,
    renewsAt: renewal,
    resetsAt,
    estimatedResetDate: monthly && !resetsAt && annual && renewal
      ? estimatedResetDate(now, renewal, timeZone) : undefined,
  });
}

export function publicSuno(credits: Credits) {
  const { scope, remaining, allowance, observedAt, resetsAt } = credits;
  return { scope, remaining, allowance, observedAt, resetsAt,
    estimatedResetDate: scope === "monthly" && !resetsAt ? credits.estimatedResetDate : undefined };
}

function observation(credits: Credits, shared: boolean): SunoReading {
  return { ...publicSuno(credits), monthlyUsed: credits.monthlyUsed, shared };
}

export interface SunoStore {
  read(): Cache | undefined;
  save(cache: Cache): void;
  clear(): void;
  grant(): Promise<Grant>;
  authorize(grant: Grant): Promise<void>;
  forget(): Promise<void>;
}

// Load the native credential store only for a connected or connecting user.
export function localSunoStore(file: string): SunoStore {
  async function keyring() {
    const { AsyncEntry } = await import("@napi-rs/keyring");
    return new AsyncEntry("Worklog", "Suno");
  }
  return {
    read: () => existsSync(file) ? cacheSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined,
    save(cache) {
      const temporary = file + ".tmp";
      writeFileSync(temporary, JSON.stringify(cacheSchema.parse(cache)), { mode: 0o600 });
      renameSync(temporary, file);
    },
    clear: () => rmSync(file, { force: true }),
    async grant() {
      const value = await (await keyring()).getPassword();
      return grantSchema.parse(JSON.parse(value ?? "null"));
    },
    async authorize(grant) { await (await keyring()).setPassword(JSON.stringify(grant)); },
    async forget() { await (await keyring()).deletePassword(); },
  };
}

const random = () => randomBytes(32).toString("base64url");
type Pending = { state: string; verifier: string; clientId: string; expires: number; share: boolean };
type State = "disabled" | "idle" | "running" | "succeeded" | "failed";

export class SunoAccount {
  private pending: Pending | undefined;
  private cache: Cache | undefined;
  private access: { token: string; expires: number; key: string } | undefined;
  private cycles: ReturnType<typeof sunoCycles> | undefined;
  private retry: NodeJS.Timeout | undefined;
  private failures = 0;
  private closed = false;
  private unavailable = false;
  private active: Promise<{ status: State }> | undefined;
  private started = -Infinity;
  private changing = false;
  private status: State = "disabled";

  constructor(private store: SunoStore, private events: ServiceEventHub,
              private now: () => Date, private storage: Storage, private request = fetch,
              private timeZone = DEFAULT_TIME_ZONE, private identity = sunoIdentity) {
    try {
      const saved = store.read();
      if (!saved) return;
      // Isolate a pre-upgrade cache until the existing grant verifies. Persist
      // the temporary key before importing so a crash can safely replay it.
      if (!saved.accountKey) {
        saved.accountKey = randomBytes(32).toString("hex");
        saved.provisional = true;
        store.save(saved);
      }
      storage.recordSuno(saved.accountKey, [
        ...(saved.history ?? []).map(row => observation(row, saved.share)),
        observation(saved.credits, saved.sharedAtCheck ?? saved.share),
      ]);
      this.cache = saved;
      this.status = "idle";
    } catch { this.status = "failed"; this.unavailable = true; }
  }

  // Missing/corrupted evidence during a read must not look like an explicit opt-out.
  get publicationUnavailable() { return this.unavailable || Boolean(this.cache?.share && this.cache.provisional); }
  get state() { return this.status; }
  get enabled() { return Boolean(this.cache); }
  get sharing() { return this.cache?.share === true; }
  get snapshot() {
    if (this.cache?.accountKey && !this.cycles) {
      this.cycles = sunoCycles(this.storage.querySunoHistory(this.cache.accountKey), this.timeZone).slice(0, 3);
    }
    return {
      status: this.status === "failed" ? "failed" : this.cache ? "connected" : "disconnected",
      credits: this.cache?.credits, cycles: this.cycles,
    };
  }
  get shared() {
    return this.cache?.share && this.cache.sharedAtCheck !== false ? publicSuno(this.cache.credits) : undefined;
  }
  get sharedHistory() {
    if (!this.shared || !this.cache?.accountKey) return;
    return this.storage.querySunoHistory(this.cache.accountKey, true)
      .filter(row => row.scope === "monthly").map(publicSuno);
  }
  get binding() {
    const current = this.shared;
    if (!current || !this.cache?.accountKey || this.cache.provisional) return null;
    return { observedAt: current.observedAt,
      binding: createHash("sha256").update("worklog-suno-pair-v1:" + this.cache.accountKey).digest("hex") };
  }

  private async send(url: string, options: RequestInit) {
    return this.request(url, { ...options, signal: AbortSignal.timeout(10_000), redirect: "error" });
  }

  async start(share: boolean) {
    const response = await this.send(oauth + "register/", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Worklog", redirect_uris: [redirect],
        grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
        token_endpoint_auth_method: "none", scope }),
    });
    if (!response.ok) throw new Error("Registration failed");
    const { client_id: clientId } = z.object({ client_id: z.string().min(1) }).parse(await response.json());
    const state = random(), verifier = random();
    this.pending = { clientId, state, verifier, expires: this.now().getTime() + 600_000, share };
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, scope,
      state, response_type: "code", resource: origin, code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url") });
    return { url: oauth + "authorize/?" + params, state };
  }

  private async token(clientId: string, fields: Record<string, string>) {
    const response = await this.send(oauth + "token/", {
      method: "POST", body: new URLSearchParams({ client_id: clientId, resource: origin, ...fields }),
    });
    if (!response.ok) throw new Error("Authorization failed");
    const result = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1).optional(),
      expires_in: count.optional() }).parse(await response.json());
    const refresh = result.refresh_token ?? fields.refresh_token;
    if (!refresh) throw new Error("Missing refresh token");
    return { grant: { clientId, refresh }, access: { token: result.access_token,
      expires: this.now().getTime() + ((result.expires_in ?? 300) - 30) * 1000 } };
  }

  private async usage(token: string) {
    return this.send(origin + "/v0/account/usage", { headers: { Authorization: "Bearer " + token } });
  }

  private async readUsage(response: Response) {
    if (!response.ok) throw new Error("Usage unavailable");
    return sunoCredits(await response.json(), this.now(), this.timeZone);
  }

  async finish(code: string, state: string) {
    const login = this.pending;
    if (!login || login.state !== state || login.expires <= this.now().getTime() || this.changing) {
      throw new Error("Invalid sign-in");
    }
    this.pending = undefined;
    this.changing = true;
    try {
      await this.active;
      const { grant, access } = await this.token(login.clientId, {
        code, code_verifier: login.verifier, grant_type: "authorization_code", redirect_uri: redirect,
      });
      const key = await this.identity(access.token, grant.clientId, this.now());
      const credits = await this.readUsage(await this.usage(access.token));
      // Never carry over a previous account's cache or its publication choice.
      this.clear();
      try {
        await this.store.authorize(grant);
        this.save(credits, login.share, key);
        this.access = { ...access, key };
        this.started = this.now().getTime();
      } catch {
        this.status = "failed";
        this.notify("partial");
        await this.store.forget();
        throw new Error("Could not save Suno connection");
      }
    } finally { this.changing = false; }
  }

  private clear() {
    this.store.clear();
    this.unavailable = false;
    clearTimeout(this.retry);
    this.failures = 0;
    this.cycles = undefined;
    this.cache = undefined;
    this.access = undefined;
    this.status = "disabled";
  }

  async disconnect() {
    if (this.changing) throw new Error("Connection busy");
    this.changing = true;
    this.pending = undefined;
    try {
      await this.active;
      this.clear();
      this.notify("succeeded");
      await this.store.forget();
    } catch {
      this.status = "failed";
      throw new Error("Could not clear Suno connection");
    } finally { this.changing = false; }
  }

  setSharing(share: boolean) {
    if (!this.cache || this.changing) throw new Error("Connection unavailable");
    const current = this.cache;
    this.store.save({ ...current, share, sharedAtCheck: current.sharedAtCheck ?? current.share });
    // A refresh already in flight holds the same reference. Never republish a
    // reading made while sharing was disabled, even briefly on re-enrollment.
    current.sharedAtCheck ??= current.share;
    current.share = share;
    if (share && !current.sharedAtCheck) void this.sync();
    else this.notify("succeeded");
  }

  private notify(status: State | "partial") {
    this.events.publish({ event: "suno-sync", data: { status } });
  }

  private save(credits: Credits, share: boolean, accountKey: string) {
    const cache = { credits, share, accountKey, sharedAtCheck: share };
    this.storage.recordSuno(accountKey, [observation(credits, share)]);
    this.store.save(cache);
    this.cycles = undefined;
    this.failures = 0;
    clearTimeout(this.retry);
    this.cache = cache;
    this.status = "succeeded";
    this.notify(this.status);
  }

  async close() {
    this.closed = true;
    clearTimeout(this.retry);
    await this.active;
  }

  refreshIfIdle() {
    if (this.enabled && this.now().getTime() - this.started >= 5 * 60_000) void this.sync();
  }

  sync() {
    if (this.active) return this.active;
    if (!this.cache || this.changing || this.closed) return Promise.resolve({ status: this.status });
    clearTimeout(this.retry);
    this.started = this.now().getTime();
    this.status = "running";
    this.active = this.refresh(this.cache).finally(() => { this.active = undefined; });
    this.notify("running");
    return this.active;
  }

  private async refresh(cache: Cache) {
    try {
      let response = this.access && this.access.expires > this.now().getTime()
        ? await this.usage(this.access.token) : undefined;
      if (!response || response.status === 401) {
        const current = await this.store.grant();
        const { grant, access } = await this.token(current.clientId, {
          grant_type: "refresh_token", refresh_token: current.refresh,
        });
        if (grant.refresh !== current.refresh) await this.store.authorize(grant);
        const key = await this.identity(access.token, grant.clientId, this.now());
        if (!cache.provisional && cache.accountKey !== key) throw new Error("Unexpected Suno account");
        this.access = { ...access, key };
        response = await this.usage(access.token);
      }
      const credits = await this.readUsage(response);
      if (!this.access || Date.parse(credits.observedAt) < Date.parse(cache.credits.observedAt)) {
        throw new Error("Out-of-order Suno reading");
      }
      if (cache.provisional && cache.accountKey) this.storage.rekeySuno(cache.accountKey, this.access.key);
      this.save(credits, cache.share, this.access.key);
    } catch {
      this.status = "failed";
      // Bound retry traffic on outages. The normal sync and manual refresh
      // remain available after both attempts fail.
      if (!this.closed && !this.changing && ++this.failures <= 2) {
        this.retry = setTimeout(() => { void this.sync(); }, this.failures * 30_000);
        this.retry.unref();
      }
      this.notify(this.status);
    }
    return { status: this.status };
  }
}
