import { sumTokenDays } from "./token-activity.js";
import {
  localDateForInstant,
  utcRangeForLocalDate,
  type EventPayloads,
} from "@agent-dashboard/domain";
import type { Storage } from "@agent-dashboard/storage";
import { buildAgentActivity } from "./agent-activity.js";
import { GITHUB_SOURCE_ID } from "./github-sync.js";

export const PERIODS = ["day", "week", "month", "year", "all"] as const;
export type SummaryPeriod = (typeof PERIODS)[number];

type PeriodStorage = Pick<
  Storage,
  "getCoverage" | "listGitActivityEvents" | "listProjects" | "queryDailyObservedTokens"
  | "queryDailyCodexAgentActivity" | "queryHourlyCodexActivity"
>;

function shiftLocalDate(localDate: string, days: number): string {
  const [year, month, day] = localDate.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function startForPeriod(period: SummaryPeriod, today: string): string {
  if (period === "all") return "1970-01-01";
  if (period === "year") return `${today.slice(0, 4)}-01-01`;
  if (period === "month") return shiftLocalDate(today, -29);
  if (period === "week") return shiftLocalDate(today, -6);
  return today;
}

export function boundsForPeriod(period: SummaryPeriod, timeZone: string, now = new Date()) {
  const today = localDateForInstant(now, timeZone);
  const startLocalDate = startForPeriod(period, today);
  const endLocalDateExclusive = shiftLocalDate(today, 1);
  return {
    startLocalDate,
    endLocalDateExclusive,
    start: utcRangeForLocalDate(startLocalDate, timeZone).start,
    end: utcRangeForLocalDate(endLocalDateExclusive, timeZone).start,
  };
}

function hourlyActivity(
  storage: PeriodStorage,
  range: { start: string; end: string; timeZone: string },
  now: Date,
  events: ReturnType<Storage["listGitActivityEvents"]>,
  agentCoverage: ReturnType<Storage["getCoverage"]>,
  partialTokens: boolean,
) {
  const start = Date.parse(range.start);
  const hour = 3_600_000;
  const commits = storage.getCoverage(`${GITHUB_SOURCE_ID}:commits`, now);
  const pushes = storage.getCoverage(`${GITHUB_SOURCE_ID}:pushes`, now);
  const codex = storage.queryHourlyCodexActivity(range);
  // Count real elapsed hours from reporting midnight. DST days can have 23 or 25.
  const hours = Array.from({ length: Math.floor((now.getTime() - start) / hour) + 1 },
    () => ({ commits: 0, pushes: 0, projects: 0 }));
  const projects = new Set<string>();
  // Events are newest first. Credit each project to its first Git event today.
  for (const event of events.toReversed()) {
    const row = hours[Math.floor((Date.parse(event.occurredAt) - start) / hour)];
    if (!row) continue;
    if (event.eventType === "git.commit.discovered") row.commits++;
    else if (event.eventType === "github.push.observed") row.pushes++;
    if (event.repositoryId && !projects.has(event.repositoryId)) {
      projects.add(event.repositoryId);
      row.projects++;
    }
  }
  return hours.map((git, index) => {
    const date = new Date(start + index * hour).toISOString();
    const end = new Date(start + (index + 1) * hour).toISOString();
    const local = codex.get(index);
    const hasCommits = git.commits > 0 || (commits?.lastSucceededAt ?? "") >= date;
    const hasPushes = git.pushes > 0 || (pushes?.lastSucceededAt ?? "") >= date;
    const hasAgents = Boolean(local?.agents || local?.subagents)
      || (agentCoverage?.coverageStart !== undefined && agentCoverage.coverageStart < end
        && (agentCoverage.coverageEnd ?? "") >= date);
    const partialMetrics: string[] = [];
    if (hasCommits && commits?.completeness !== "complete") partialMetrics.push("commits");
    if (hasPushes && pushes?.completeness !== "complete") partialMetrics.push("pushes");
    if ((hasCommits || hasPushes) && (commits?.completeness !== "complete" || pushes?.completeness !== "complete"))
      partialMetrics.push("projects");
    if (hasAgents && agentCoverage?.completeness !== "complete") partialMetrics.push("agents", "subagents");
    if (local?.tokens != null && partialTokens) partialMetrics.push("tokens");
    return {
      date,
      commits: hasCommits ? git.commits : null,
      pushes: hasPushes ? git.pushes : null,
      projects: hasCommits || hasPushes ? git.projects : null,
      agents: hasAgents ? local?.agents ?? 0 : null,
      subagents: hasAgents ? local?.subagents ?? 0 : null,
      tokens: local?.tokens ?? null,
      partialMetrics,
    };
  });
}

export function buildPeriodSummary(
  storage: PeriodStorage,
  options: { period: SummaryPeriod; timeZone: string; now?: Date },
) {
  const now = options.now ?? new Date();
  const bounds = boundsForPeriod(options.period, options.timeZone, now);
  const range = { start: bounds.start, end: bounds.end };
  const events = storage.listGitActivityEvents(range);
  const projectNames = new Map(storage.listProjects().map((project) => [project.id, project.name]));
  const tokenUsage = sumTokenDays(storage.queryDailyObservedTokens({ ...range, timeZone: options.timeZone }));
  const { agents, subagents, coverage } = buildAgentActivity(storage, range, options.timeZone, now);
  const activeDays = new Set(events.map((event) => localDateForInstant(event.occurredAt, options.timeZone)));
  const pushes = events.filter((event) => event.eventType === "github.push.observed");
  const pushKinds = { push: 0, force_push: 0, branch_creation: 0, branch_deletion: 0, unknown: 0 };
  for (const push of pushes) pushKinds[push.payload.activityKind ?? "unknown"]++;

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    period: options.period,
    timezone: options.timeZone,
    range,
    ...(options.period === "day" ? {
      hourlyActivity: hourlyActivity(storage, { ...range, timeZone: options.timeZone }, now, events, coverage,
        tokenUsage.tokensKnowledge === "partial"),
    } : {}),
    metrics: {
      tokens: tokenUsage.tokens,
      tokensKnowledge: tokenUsage.tokensKnowledge,
      agents,
      subagents,
      commits: events.filter((event) => event.eventType === "git.commit.discovered").length,
      pushes: pushes.length,
      pushKinds,
      activeDays: activeDays.size,
      projects: new Set(events.flatMap((event) => event.repositoryId ?? [])).size,
    },
    recentActivity: events.slice(0, 5).map((event) => {
      const projectName = event.repositoryId === undefined ? undefined : projectNames.get(event.repositoryId);
      if (event.eventType === "git.commit.discovered") {
        const payload = event.payload as EventPayloads["git.commit.discovered"];
        return {
          eventId: event.eventId,
          eventType: event.eventType,
          occurredAt: event.occurredAt,
          projectName,
          summary: payload.subject ?? `Commit ${payload.sha.slice(0, 7)}`,
        };
      }
      const payload = event.payload as EventPayloads["github.push.observed"];
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        occurredAt: event.occurredAt,
        projectName,
        summary: `Push observed on ${projectName ?? "unknown project"}/${payload.ref.replace(/^refs\/heads\//, "")}`,
      };
    }),
  };
}
