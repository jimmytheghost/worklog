import { sumTokenDays } from "./token-activity.js";
import {
  localDateForInstant,
  utcRangeForLocalDate,
  type EventPayloads,
} from "@agent-dashboard/domain";
import type { Storage } from "@agent-dashboard/storage";
import { buildAgentActivity } from "./agent-activity.js";

export const PERIODS = ["day", "week", "month", "year", "all"] as const;
export type SummaryPeriod = (typeof PERIODS)[number];

type PeriodStorage = Pick<
  Storage,
  "getCoverage" | "listGitActivityEvents" | "listProjects" | "queryDailyObservedTokens" | "queryDailyGitActivity" | "queryDailyCodexAgentActivity"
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
  const { agents, subagents } = buildAgentActivity(storage, range, options.timeZone, options.now);
  const activityDays = storage.queryDailyGitActivity({
    startLocalDate: bounds.startLocalDate,
    endLocalDateExclusive: bounds.endLocalDateExclusive,
    timeZone: options.timeZone,
  });

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    period: options.period,
    timezone: options.timeZone,
    range,
    metrics: {
      tokens: tokenUsage.tokens,
      tokensKnowledge: tokenUsage.tokensKnowledge,
      agents,
      subagents,
      commits: events.filter((event) => event.eventType === "git.commit.discovered").length,
      pushes: events.filter((event) => event.eventType === "github.push.observed").length,
      activeDays: activityDays.filter((day) => day.commits > 0 || day.pushes > 0).length,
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
