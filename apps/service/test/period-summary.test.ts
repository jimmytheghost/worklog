import { commitIdempotencyKey, parseNormalizedEvent } from "@agent-dashboard/domain";
import { openStorage } from "@agent-dashboard/storage";
import { afterEach, describe, expect, it } from "vitest";

import { boundsForPeriod, buildPeriodSummary } from "../src/period-summary.js";

const stores: ReturnType<typeof openStorage>[] = [];
afterEach(() => stores.splice(0).forEach((storage) => storage.close()));

function storage() {
  const value = openStorage({ filename: ":memory:" });
  stores.push(value);
  value.upsertSource({ id: "github:primary", system: "github", immutableSourceId: "42" });
  value.upsertProject({ id: "github:1", sourceId: "github:primary", immutableSourceId: "1", name: "worklog" });
  return value;
}

function commit(occurredAt: string, sha = "a".repeat(40)) {
  const key = commitIdempotencyKey("github:1", sha);
  return parseNormalizedEvent({
    eventId: key, eventType: "git.commit.discovered", schemaVersion: 1,
    entityType: "commit", entityId: `github:1:commit:${sha}`, repositoryId: "github:1",
    occurredAt, occurredAtSource: "source", observedAt: "2026-09-01T04:00:00.000Z",
    sourceSystem: "github", sourceAccountId: "42", sourceRecordId: sha,
    adapterName: "period-test", adapterVersion: "1.0.0", idempotencyKey: key,
    attribution: "unknown", confidence: "unknown", completeness: "partial",
    payload: { sha, subject: "Add range picker", committerOccurredAt: occurredAt, parentShas: [] },
  });
}

describe("period summary", () => {
  it("uses local calendar boundaries for day, week, month, and year", () => {
    const now = new Date("2026-09-01T04:00:00.000Z"); // Aug 31 in Denver
    expect(boundsForPeriod("day", "America/Denver", now).startLocalDate).toBe("2026-08-31");
    expect(boundsForPeriod("week", "America/Denver", now).startLocalDate).toBe("2026-08-25");
    expect(boundsForPeriod("month", "America/Denver", now).startLocalDate).toBe("2026-08-02");
    expect(boundsForPeriod("year", "America/Denver", now).startLocalDate).toBe("2026-01-01");
    expect(boundsForPeriod("all", "America/Denver", now).startLocalDate).toBe("1970-01-01");
  });

  it.each([
    ["2026-09-03T02:37:00.000Z", "2026-08-04", "2026-09-03", "2026-08-04T06:00:00.000Z", "2026-09-03T06:00:00.000Z"],
    ["2026-01-02T19:00:00.000Z", "2025-12-04", "2026-01-03", "2025-12-04T07:00:00.000Z", "2026-01-03T07:00:00.000Z"],
    ["2026-03-20T18:00:00.000Z", "2026-02-19", "2026-03-21", "2026-02-19T07:00:00.000Z", "2026-03-21T06:00:00.000Z"],
    ["2028-03-01T19:00:00.000Z", "2028-02-01", "2028-03-02", "2028-02-01T07:00:00.000Z", "2028-03-02T07:00:00.000Z"],
  ])("includes today and the previous 29 local days for Month at %s", (instant, startLocalDate, endLocalDateExclusive, start, end) => {
    expect(boundsForPeriod("month", "America/Denver", new Date(instant))).toEqual({
      startLocalDate, endLocalDateExclusive, start, end,
    });
  });

  it("includes the first and last days of the rolling month and excludes adjacent days", () => {
    const value = storage();
    value.insertEvents([
      commit("2026-08-04T05:59:59.999Z", "a".repeat(40)), // Aug 3: outside
      commit("2026-08-04T06:00:00.000Z", "b".repeat(40)), // Aug 4: first day
      commit("2026-09-03T05:59:59.999Z", "c".repeat(40)), // Sep 2: today
      commit("2026-09-03T06:00:00.000Z", "d".repeat(40)), // Sep 3: outside
    ]);
    const month = buildPeriodSummary(value, {
      period: "month", timeZone: "America/Denver", now: new Date("2026-09-03T05:59:59.999Z"),
    });
    expect(month).not.toHaveProperty("hourlyActivity");
    expect(month.metrics).toMatchObject({ commits: 2, pushes: 0, activeDays: 2, projects: 1 });
    expect(month.recentActivity.map((event) => event.occurredAt)).toEqual([
      "2026-09-03T05:59:59.999Z", "2026-08-04T06:00:00.000Z",
    ]);
  });

  it("returns only activity inside the selected period", () => {
    const value = storage();
    value.insertEvents([commit("2026-08-31T18:00:00.000Z")]);
    const day = buildPeriodSummary(value, {
      period: "day", timeZone: "America/Denver", now: new Date("2026-09-01T04:00:00.000Z"),
    });
    expect(day.metrics).toMatchObject({ commits: 1, pushes: 0, activeDays: 1, projects: 1 });
    expect(day.recentActivity[0]).toMatchObject({ projectName: "worklog", summary: "Add range picker" });
    expect(day.generatedAt).toBe("2026-09-01T04:00:00.000Z");
  });

  it("buckets the full calendar day through this hour, preserving zeroes, gaps and distinct projects", () => {
    const value = storage();
    const now = new Date("2026-08-31T09:21:00.000Z");
    value.upsertCoverage({
      sourceId: "github:primary", coverageKey: "github:primary:commits", metric: "commits",
      completeness: "partial", lastSucceededAt: "2026-08-31T08:59:00.000Z",
    });
    value.insertEvents([
      commit("2026-08-31T05:59:59.999Z"),
      commit("2026-08-31T06:00:00.000Z", "b".repeat(40)),
      commit("2026-08-31T06:59:59.999Z", "c".repeat(40)),
      commit("2026-08-31T07:00:00.000Z", "d".repeat(40)),
    ]);
    value.upsertTokenBuckets([
      { sessionId: "synthetic", instant: "2026-08-31T06:01:00.000Z", tokens: 0, partial: false },
      { sessionId: "synthetic", instant: "2026-08-31T08:03:00.000Z", tokens: 12, partial: true },
      { sessionId: "synthetic", instant: "2026-08-31T08:04:00.000Z", tokens: 7, partial: false },
    ]);
    const day = buildPeriodSummary(value, { period: "day", timeZone: "America/Denver", now });
    const hours = day.hourlyActivity!;
    expect(hours).toHaveLength(4);
    expect(hours.map(row => row.commits)).toEqual([2, 1, 0, null]);
    expect(hours.map(row => row.projects)).toEqual([1, 0, 0, null]);
    expect(hours.map(row => row.tokens)).toEqual([0, null, 19, null]);
    expect(hours.every(row => row.pushes === null && row.agents === null && row.subagents === null)).toBe(true);
    expect(hours[2]?.partialMetrics).toContain("tokens");
    expect(day.metrics).toMatchObject({ commits: 3, projects: 1, tokens: 19 });
    expect(JSON.stringify(hours)).not.toMatch(/synthetic|sessionId|repositoryId|subject/);
  });

  it.each([
    ["2026-03-09T05:59:00.000Z", "2026-03-08T07:00:00.000Z", 23],
    ["2026-11-02T06:59:00.000Z", "2026-11-01T06:00:00.000Z", 25],
    ["2026-12-24T07:01:00.000Z", "2026-12-24T07:00:00.000Z", 1],
  ])("keeps distinct hourly instants from Denver midnight to %s", (instant, first, count) => {
    const day = buildPeriodSummary(storage(), { period: "day", timeZone: "America/Denver", now: new Date(instant) });
    const hours = day.hourlyActivity!;
    expect(hours).toHaveLength(count);
    expect(hours[0]?.date).toBe(first);
    expect(new Set(hours.map(row => row.date)).size).toBe(count);
    expect(hours.at(-1)?.date).toBe(instant.slice(0, 13) + ":00:00.000Z");
  });
});
