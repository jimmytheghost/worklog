import { createHash } from "node:crypto";
import { localDateForInstant, type CodexAccountUsageSnapshot, type EventPayloads } from "@agent-dashboard/domain";
import type { Storage } from "@agent-dashboard/storage";

import { buildAgentActivity } from "./agent-activity.js";
import { CODEX_COVERAGE_KEY } from "./codex-sync.js";
import { GITHUB_SOURCE_ID } from "./github-sync.js";
import { sumTokenDays } from "./token-activity.js";
import { boundsForPeriod } from "./period-summary.js";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

// The private pairing check is never serialized into the dashboard or public feeds.
export function accountBinding(account?: CodexAccountUsageSnapshot) {
  const eligible = account?.pairingEligible && /^[a-f0-9]{64}$/.test(account.sourceInstanceId);
  return {
    observedAt: account?.observedAt ?? null,
    binding: eligible ? digest("worklog-pair-v1:" + account.sourceInstanceId) : null,
  };
}

export function publicTokens(account: CodexAccountUsageSnapshot | undefined, now: Date) {
  if (!account || !Number.isFinite(Date.parse(account.observedAt)) || Date.parse(account.observedAt) > now.getTime()) return null;
  const { tokenUsage: usage, observedAt } = account;
  const buckets = new Map<string, number | null>();
  const latestLabel = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  if (Array.isArray(usage.daily)) {
    for (const row of usage.daily) {
      const date = row?.date;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
        || date < "1970-01-01" || date > latestLabel
        || new Date(date).toISOString().slice(0, 10) !== date) continue;
      buckets.set(date, buckets.has(date) ? null : count(row.tokens));
    }
  }
  const daily = Array.isArray(usage.daily)
    ? [...buckets].sort(([a], [b]) => a.localeCompare(b)).flatMap(([date, tokens]) => tokens === null ? [] : [{ date, tokens }])
    : null;
  return { observedAt, lifetimeTokens: count(usage.lifetimeTokens), daily,
    peakDailyTokens: count(usage.peakDailyTokens), currentStreakDays: count(usage.currentStreakDays),
    longestStreakDays: count(usage.longestStreakDays) };
}

interface PublicProject {
  key: string;
  name: string;
  commits: number;
  pushes: number;
  activity: Array<{ date: string; occurredAt: string; kind: "commit" | "push"; subject: string; url?: string; key?: string; gitKind?: string }>;
}

/** Aligned snapshots let separately scheduled devices share an exact 24-hour window. */
function rolling24Hours(storage: Storage, timeZone: string, now: Date) {
  const quarterHour = 15 * 60 * 1_000;
  const latestEnd = Math.floor(now.getTime() / quarterHour) * quarterHour;
  const coverage = storage.getCoverage(CODEX_COVERAGE_KEY, now);
  return Array.from({ length: 4 }, (_, offset) => {
    const end = new Date(latestEnd - offset * quarterHour).toISOString();
    const start = new Date(Date.parse(end) - 24 * 60 * 60 * 1_000).toISOString();
    const days = storage.queryDailyObservedTokens({ start, end, timeZone });
    const usage = sumTokenDays(days);
    // A successful experimental scan can still have missing rollouts/counters.
    // Only exhaustive coverage of this entire interval establishes an empty zero.
    const observedZero = days.length === 0 && coverage?.completeness === "complete"
      && coverage.coverageStart !== undefined && coverage.coverageStart <= start
      && coverage.coverageEnd !== undefined && coverage.coverageEnd >= end;
    if (observedZero) {
      usage.tokens = 0;
      usage.tokensKnowledge = "complete";
    }
    const reportedThrough = coverage?.coverageEnd ?? coverage?.lastSucceededAt;
    if (usage.tokens !== null && (reportedThrough === undefined || reportedThrough < end)) {
      usage.tokensKnowledge = "partial";
    }
    const agents = buildAgentActivity(storage, { start, end }, timeZone, now);
    return { start, end, ...usage, agents: agents.agents,
      subagents: agents.subagents, agentDays: agents.days };
  });
}

export function buildPublicActivity(storage: Storage, timeZone: string, now: Date) {
  const range = boundsForPeriod("all", timeZone, now);
  const currentMonth = localDateForInstant(now, timeZone).slice(0, 7);
  const { days, coverage: agentCoverage } = buildAgentActivity(storage, range, timeZone, now);
  const commits = storage.getCoverage(`${GITHUB_SOURCE_ID}:commits`, now);
  const pushes = storage.getCoverage(`${GITHUB_SOURCE_ID}:pushes`, now);
  const projects = new Map(storage.listProjects().map((project) => {
    const key = digest(project.id);
    const slug = project.owner && `${project.owner}/${project.name}`;
    const isPublic = project.visibility === "public" && !!slug && /^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(slug);
    return [project.id, { key, isPublic, name: isPublic && slug ? slug : "Private project " + key.slice(0, 12) }];
  }));
  const byMonth = new Map<string, Map<string, PublicProject>>();

  for (const event of storage.listGitActivityEvents(range)) {
    const identity = projects.get(event.repositoryId ?? "");
    if (!identity) continue;
    const { name, key, isPublic } = identity;
    const date = localDateForInstant(event.occurredAt, timeZone);
    const month = date.slice(0, 7);
    const monthProjects = byMonth.get(month) ?? new Map<string, PublicProject>();
    const project = monthProjects.get(name) ?? { key, name, commits: 0, pushes: 0, activity: [] };
    if (event.eventType === "git.commit.discovered") {
      const payload = event.payload as EventPayloads["git.commit.discovered"];
      const url = isPublic
        ? `https://github.com/${name}/commit/${payload.sha}`
        : undefined;
      project.commits += 1;
      project.activity.push({
        date, occurredAt: event.occurredAt, kind: "commit", subject: isPublic ? payload.subject ?? "Commit" : "Private commit",
        key: digest(key + ":" + payload.sha.toLowerCase()),
        ...(url === undefined ? {} : { url }),
      });
    } else {
      project.pushes += 1;
      const payload = event.payload as EventPayloads["github.push.observed"];
      const gitKind = payload.activityKind ?? (payload.forced ? "force_push" : undefined);
      project.activity.push({ date, occurredAt: event.occurredAt, kind: "push", subject: "Push observed",
        ...(gitKind ? { gitKind } : {}),
        ...(/^github\.push:\d+:\d+:\d+:activity:.+/.test(event.eventId) ? { key: digest(event.eventId) } : {}),
      });
    }
    monthProjects.set(name, project);
    byMonth.set(month, monthProjects);
  }

  const agentDaysByMonth = new Map<string, typeof days>();
  for (const day of days) {
    const month = day.localDate.slice(0, 7);
    const monthlyDays = agentDaysByMonth.get(month) ?? [];
    monthlyDays.push(day);
    agentDaysByMonth.set(month, monthlyDays);
  }

  const projectDays = storage.queryDailyProjectActivity({ ...range, timeZone });
  const tokenDays = storage.queryDailyObservedTokens({ ...range, timeZone });
  const tokensByMonth = new Map<string, typeof tokenDays>();
  for (const day of tokenDays) {
    const month = day.localDate.slice(0, 7);
    const rows = tokensByMonth.get(month) ?? [];
    rows.push(day);
    tokensByMonth.set(month, rows);
  }

  const accountTokens = publicTokens(storage.getCodexAccountUsage(), now);
  const firstMonth = [accountTokens?.daily?.[0]?.date.slice(0, 7) ?? currentMonth, currentMonth, ...byMonth.keys(), ...agentDaysByMonth.keys(), ...tokensByMonth.keys()].sort()[0]!;
  const months: string[] = [];
  const cursor = new Date(`${firstMonth}-01T00:00:00.000Z`);
  for (let month = firstMonth; month <= currentMonth; month = cursor.toISOString().slice(0, 7)) {
    months.push(month);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return {
    schemaVersion: 1,
    publicProjectionVersion: 2,
    accountTokens,
    generatedAt: now.toISOString(),
    timeZone,
    usageHistory: storage.queryAllowanceHistory(),
    rolling24Hours: rolling24Hours(storage, timeZone, now),
    coverage: {
      commitsAt: commits?.lastSucceededAt ?? null,
      pushesAt: pushes?.lastSucceededAt ?? null,
      agentsAt: agentCoverage?.lastSucceededAt ?? null,
      agentsFrom: agentCoverage?.coverageStart
        ? localDateForInstant(agentCoverage.coverageStart, timeZone)
        : null,
    },
    months: months.reverse().map((month) => {
      const agentDays = agentDaysByMonth.get(month) ?? [];
      const tokenDays = tokensByMonth.get(month) ?? [];
      return {
        month,
        ...sumTokenDays(tokenDays),
        tokenDays,
        projectDays: projectDays.filter(row => row.localDate.startsWith(month + "-")),
        agentDays,
        projects: [...(byMonth.get(month)?.values() ?? [])].sort((left, right) =>
          right.commits - left.commits || right.pushes - left.pushes || left.name.localeCompare(right.name),
        ),
      };
    }),
  };
}
