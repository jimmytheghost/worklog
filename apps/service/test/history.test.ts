import { commitIdempotencyKey, parseNormalizedEvent } from "@agent-dashboard/domain";
import { openStorage } from "@agent-dashboard/storage";
import { afterEach, describe, expect, it } from "vitest";

import { buildMonthlyHistory } from "../src/history.js";
import { buildPublicActivity } from "../src/public-activity.js";

const stores: ReturnType<typeof openStorage>[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

function store() {
  const storage = openStorage({ filename: ":memory:" });
  stores.push(storage);
  storage.upsertSource({ id: "github:primary", system: "github", immutableSourceId: "42" });
  for (const [id, name] of [["github:1", "alpha"], ["github:2", "beta"], ["github:3", "quiet"]] as const) {
    storage.upsertProject({ id, sourceId: "github:primary", immutableSourceId: id, name, owner: "jimmy", defaultBranch: "main", visibility: id === "github:1" ? "public" : "private" });
  }
  return storage;
}

function commit(repositoryId: string, suffix: string, occurredAt: string, subject: string) {
  const sha = suffix.padStart(40, "a");
  const key = commitIdempotencyKey(repositoryId, sha);
  return parseNormalizedEvent({
    eventId: key,
    eventType: "git.commit.discovered",
    schemaVersion: 1,
    entityType: "commit",
    entityId: `${repositoryId}:commit:${sha}`,
    repositoryId,
    occurredAt,
    occurredAtSource: "source",
    observedAt: "2026-09-01T00:00:00.000Z",
    sourceSystem: "github",
    sourceAccountId: "42",
    sourceRecordId: sha,
    adapterName: "history-test",
    adapterVersion: "1.0.0",
    idempotencyKey: key,
    attribution: "unknown",
    confidence: "unknown",
    completeness: "partial",
    payload: { sha, subject, url: `https://github.com/jimmy/repo/commit/${sha}`, committerOccurredAt: occurredAt, parentShas: [] },
  });
}

describe("monthly work history", () => {
  it("returns every project active in the month with privacy-safe commit subjects", () => {
    const storage = store();
    storage.insertEvents([
      commit("github:1", "1", "2026-08-02T12:00:00.000Z", "Build the compact dashboard"),
      commit("github:2", "2", "2026-08-20T12:00:00.000Z", "Remember every monthly project"),
      commit("github:3", "3", "2026-07-20T12:00:00.000Z", "Outside the selected month"),
    ]);

    const history = buildMonthlyHistory(storage, { month: "2026-08", timeZone: "UTC" });

    expect(history.summary).toMatchObject({ projects: 2, commits: 2, pushes: 0 });
    expect(history.projects.map((project) => project.name)).toEqual(["beta", "alpha"]);
    expect(history.projects.flatMap((project) => project.activity).map((event) => event.subject)).toEqual([
      "Remember every monthly project",
      "Build the compact dashboard",
    ]);
  });

  it("rejects invalid month input", () => {
    expect(() => buildMonthlyHistory(store(), { month: "August", timeZone: "UTC" })).toThrow(/YYYY-MM/);
  });

  it("exports repository names and subjects with a commit URL from the stored repository and SHA", () => {
    const storage = store();
    storage.insertEvents([commit("github:1", "1", "2026-08-02T02:00:00.000Z", "Build the dashboard")]);
    const snapshot = buildPublicActivity(storage, "America/Denver", new Date("2026-08-10T12:00:00.000Z"));
    expect(snapshot.months[0]?.projects).toEqual([{
      key: expect.stringMatching(/^[a-f0-9]{64}$/), name: "jimmy/alpha",
      commits: 1,
      pushes: 0,
      activity: [{
        key: expect.stringMatching(/^[a-f0-9]{64}$/), date: "2026-08-01", occurredAt: "2026-08-02T02:00:00.000Z", kind: "commit", subject: "Build the dashboard",
        url: `https://github.com/jimmy/alpha/commit/${"1".padStart(40, "a")}`,
      }],
    }]);
  });
});


it("keeps private commit details local and gives anonymous rows stable identities", () => {
  const db = store();
  db.insertEvents([commit("github:2", "a", "2026-08-02T02:00:00.000Z", "PRIVATE_SUBJECT")]);
  const now = new Date("2026-08-10T12:00:00.000Z");
  const snapshot = buildPublicActivity(db, "UTC", now);
  expect(snapshot.publicProjectionVersion).toBe(2);
  expect(JSON.stringify(snapshot)).not.toMatch(/jimmy|beta|PRIVATE_SUBJECT|github:2|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|https:/);
  expect(snapshot.months[0]?.projects[0]).toMatchObject({
    name: expect.stringMatching(/^Private project [a-f0-9]{12}$/), commits: 1,
    activity: [{ kind: "commit", subject: "Private commit", key: expect.stringMatching(/^[a-f0-9]{64}$/) }],
  });
  expect(buildPublicActivity(db, "UTC", now)).toEqual(snapshot);
  expect(JSON.stringify(buildMonthlyHistory(db, { month: "2026-08", timeZone: "UTC" }))).toContain("PRIVATE_SUBJECT");
});
