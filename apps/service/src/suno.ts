import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { DEFAULT_TIME_ZONE, localDateForInstant } from "@agent-dashboard/domain";
import { z } from "zod";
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
const cacheSchema = z.object({ credits: creditsSchema, share: z.boolean(), history: readingSchema.array().optional() });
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

// Retain only the real endpoints of unchanged runs up to 15 minutes long.
// A different grant or a new sharing period starts with no prior observations.
function withHistory(credits: Credits, share: boolean, previous?: Cache): Cache {
  if (!share) return { credits, share };
  const history = previous?.share ? previous.history ?? [] : [];
  if (credits.scope !== "monthly") return { credits, share, history };

  const reading = readingSchema.parse(publicSuno(credits));
  const time = Date.parse(reading.observedAt);
  const last = history.at(-1);
  const start = history.at(-2);
  const unchanged = (row: typeof reading) => row.remaining === reading.remaining && row.allowance === reading.allowance
    && row.resetsAt === reading.resetsAt && row.estimatedResetDate === reading.estimatedResetDate;
  if (last && time < Date.parse(last.observedAt)) throw new Error("Out-of-order Suno reading");
  const replace = last && (time === Date.parse(last.observedAt) ||
    (start && previous?.credits.scope === "monthly" && time - Date.parse(start.observedAt) <= 15 * 60_000
      && unchanged(start) && unchanged(last)));
  return { credits, share, history: [...(replace ? history.slice(0, -1) : history), reading] };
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
  private access: { token: string; expires: number } | undefined;
  private active: Promise<{ status: State }> | undefined;
  private started = -Infinity;
  private changing = false;
  private status: State = "disabled";

  constructor(private store: SunoStore, private events: ServiceEventHub,
              private now: () => Date, private request = fetch, private timeZone = DEFAULT_TIME_ZONE) {
    try {
      this.cache = store.read();
      // A pre-history install has one verified reading with its original timestamp.
      if (this.cache?.share && !this.cache.history) this.cache = withHistory(this.cache.credits, true);
      if (this.cache) this.status = "idle";
    } catch { this.status = "failed"; }
  }

  get state() { return this.status; }
  get enabled() { return Boolean(this.cache); }
  get snapshot() {
    return {
      status: this.status === "failed" ? "failed" : this.cache ? "connected" : "disconnected",
      credits: this.cache?.credits,
    };
  }
  get shared() { return this.cache?.share ? publicSuno(this.cache.credits) : undefined; }

  get sharedHistory() { return this.cache?.share ? this.cache.history : undefined; }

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
      const credits = await this.readUsage(await this.usage(access.token));
      // Never carry over a previous account's cache or its publication choice.
      this.clear();
      try {
        await this.store.authorize(grant);
        this.save(withHistory(credits, login.share));
        this.access = access;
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
    const next = withHistory(this.cache.credits, share, this.cache);
    this.store.save(next);
    // A refresh already in flight holds this same object.
    this.cache.share = share;
    this.cache.history = next.history;
    this.notify("succeeded");
  }

  private notify(status: State | "partial") {
    this.events.publish({ event: "suno-sync", data: { status } });
  }

  private save(cache: Cache) {
    this.store.save(cache);
    this.cache = cache;
    this.started = this.now().getTime();
    this.status = "succeeded";
    this.notify(this.status);
  }

  refreshIfIdle() {
    if (this.enabled && this.now().getTime() - this.started >= 5 * 60_000) void this.sync();
  }

  sync() {
    if (this.active) return this.active;
    if (!this.cache || this.changing) return Promise.resolve({ status: this.status });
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
        this.access = access;
        response = await this.usage(access.token);
      }
      const credits = await this.readUsage(response);
      this.save(withHistory(credits, cache.share, cache));
    } catch {
      this.status = "failed";
      this.notify(this.status);
    }
    return { status: this.status };
  }
}
