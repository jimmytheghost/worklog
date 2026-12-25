import { createHash } from "node:crypto";
import { deduplicateEvents, type AnyNormalizedEvent } from "@agent-dashboard/domain";

import { GhApiClient } from "./client.js";
import { collectionFailure, GitHubCollectorError } from "./errors.js";
import {
  branchName,
  branchTip,
  normalizeCommit,
  normalizeRepositoryActivity,
  normalizeRepository,
  type GitHubBranchRecord,
  type GitHubCommitRecord,
  type GitHubRepositoryActivityRecord,
  type GitHubRepositoryRecord,
} from "./normalize.js";
import { ExecFileCommandRunner } from "./runner.js";
import type {
  CollectionBatch,
  CollectionCoverage,
  GitHubAccount,
  GitHubCollectionResult,
  GitHubCollectionInput,
  GitHubCollectorOptions,
  GitHubRepository,
} from "./types.js";

interface GitHubAccountRecord {
  id?: unknown;
  login?: unknown;
}

function encodePath(value: string): string {
  return encodeURIComponent(value);
}

function normalizeSince(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== "string" ||
    !/(?:Z|\+00:00)$/i.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new GitHubCollectorError("invalid_input", "GitHub collection since must be a valid UTC instant");
  }
  return new Date(value).toISOString();
}

function commitSince(input: GitHubCollectionInput) {
  const since = normalizeSince(input.since);
  if (input.verifiedHeads !== undefined && since !== undefined) {
    throw new GitHubCollectorError("invalid_input", "A bounded GitHub read cannot verify entire commit histories");
  }
  return since;
}

function dateRange(events: readonly AnyNormalizedEvent[]): Pick<CollectionCoverage, "coverageStart" | "coverageEnd"> {
  if (events.length === 0) return {};
  const dates = events.map((event) => event.occurredAt).sort();
  return { coverageStart: dates[0]!, coverageEnd: dates.at(-1)! };
}

// Read both sides of a ref change. A force push or branch deletion can be
// the last evidence of a history that disappeared between two refreshes.
function activityHeads(events: readonly AnyNormalizedEvent[]): Map<string, Set<string>> {
  const heads = new Map<string, Set<string>>();
  for (const event of [...events].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))) {
    if (event.eventType !== "github.push.observed" || !event.repositoryId) continue;
    const refs = heads.get(event.repositoryId) ?? new Set<string>();
    if (event.payload.afterSha) refs.add(event.payload.afterSha);
    if (event.payload.beforeSha) refs.add(event.payload.beforeSha);
    heads.set(event.repositoryId, refs);
  }
  return heads;
}

// Bound network concurrency without skipping any repositories or branches.
async function forEachRepository<T>(items: readonly T[], visit: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await visit(item);
    }
  }));
}

export class GitHubCollector {
  private readonly client: GhApiClient;
  private readonly now: () => Date;
  private readonly authorEmails = new Map<string, Set<string>>();
  readonly identityKey: string;

  constructor(options: GitHubCollectorOptions = {}) {
    this.client = new GhApiClient(options.runner ?? new ExecFileCommandRunner(), options.ghCommand);
    this.now = options.now ?? (() => new Date());
    for (const identity of options.authorIdentities ?? []) {
      const emails = this.authorEmails.get(identity.accountId) ?? new Set<string>();
      emails.add(identity.email.trim().toLowerCase());
      this.authorEmails.set(identity.accountId, emails);
    }
    // Persist only a fingerprint in the cursor, so adding an alias backfills
    // history once without retaining author email addresses in the ledger.
    const identities = [...this.authorEmails].flatMap(([id, emails]) => [...emails].map((email) => [id, email])).sort();
    this.identityKey = createHash("sha256").update(JSON.stringify(identities)).digest("hex");
  }

  async getAuthenticatedAccount(): Promise<GitHubAccount> {
    const record = await this.client.get<GitHubAccountRecord>("user");
    if (
      (typeof record.id !== "number" && typeof record.id !== "string") ||
      typeof record.login !== "string" ||
      record.login.length === 0
    ) {
      throw new GitHubCollectorError("malformed_response", "GitHub returned an invalid account");
    }
    return { id: String(record.id), login: record.login };
  }

  async discoverRepositories(account: GitHubAccount): Promise<{
    repositories: GitHubRepository[];
    batch: CollectionBatch;
  }> {
    const observedAt = this.now().toISOString();
    const records = await this.client.getPaginated<GitHubRepositoryRecord>(
      "user/repos?affiliation=owner,collaborator,organization_member&visibility=all&sort=full_name&direction=asc&per_page=100",
    );
    const normalized = records.map((record) => normalizeRepository(record, account, observedAt));
    const events = deduplicateEvents(normalized.map(({ event }) => event));
    return {
      repositories: normalized.map(({ repository }) => repository),
      batch: {
        events,
        coverage: {
          stream: "repositories",
          completeness: "complete",
          source: "github_rest_v3",
          endpoint: "GET /user/repos",
          observedAt,
          reason: "Complete for owned, collaborator, and organization-member repositories visible to the current gh authentication",
          ...dateRange(events),
        },
      },
    };
  }

  /** @deprecated Use discoverRepositories. Retained for API compatibility. */
  async discoverOwnedRepositories(account: GitHubAccount): Promise<{
    repositories: GitHubRepository[];
    batch: CollectionBatch;
  }> {
    return await this.discoverRepositories(account);
  }

  async importAllBranchCommits(
    account: GitHubAccount,
    repositories: readonly GitHubRepository[],
    input: GitHubCollectionInput = {},
    activity: readonly AnyNormalizedEvent[] = [],
  ): Promise<{ batch: CollectionBatch; failures: GitHubCollectionResult["failures"]; verifiedHeads?: string[] }> {
    const since = commitSince(input);
    const previous = input.verifiedHeads === undefined ? undefined : new Set(input.verifiedHeads);
    const historical = activityHeads(activity);
    const verified = new Set<string>();
    const observedAt = this.now().toISOString();
    const events: AnyNormalizedEvent[] = [];
    const failures: GitHubCollectionResult["failures"] = [];

    await forEachRepository(repositories, async (repository) => {
      const repositoryEndpoint = `repos/${encodePath(repository.owner)}/${encodePath(repository.name)}`;
      const targets = new Set<string>();
      try {
        const branches = await this.client.getPaginated<GitHubBranchRecord>(`${repositoryEndpoint}/branches?per_page=100`);
        for (const branch of branches) {
          try {
            targets.add(previous ? branchTip(branch) : branchName(branch));
          } catch (error) {
            failures.push(collectionFailure(error, "commits", repository.repositoryId));
          }
        }
      } catch (error) {
        failures.push(collectionFailure(error, "commits", repository.repositoryId));
      }

      for (const sha of historical.get(repository.repositoryId) ?? []) targets.add(sha);
      const seen = new Set<string>();
      for (const ref of targets) {
        try {
          // Pin the immutable SHA so a branch moving during pagination is
          // picked up on the next refresh. Never persist raw refs in cursors.
          const fingerprint = previous && createHash("sha256")
            .update(JSON.stringify([account.id, this.identityKey, repository.repositoryId, ref])).digest("hex");
          if (fingerprint && (previous.has(fingerprint) || seen.has(ref))) {
            verified.add(fingerprint);
            continue;
          }
          const endpoint = `${repositoryEndpoint}/commits?sha=${encodeURIComponent(ref)}&per_page=100${since === undefined ? "" : `&since=${encodeURIComponent(since)}`}`;
          const records = await this.client.getPaginated<GitHubCommitRecord>(endpoint);
          if (fingerprint && !records.some(record => record.sha === ref)) {
            throw new GitHubCollectorError("malformed_response", "GitHub omitted the requested commit");
          }
          // GitHub's username author filter can omit commits made with a linked
          // noreply address. Match the returned immutable account ID locally.
          events.push(...records
            .filter((record) => {
              if (typeof record.sha === "string" && seen.has(record.sha)) return false;
              if (record.author?.id !== undefined && record.author.id !== null) {
                return String(record.author.id) === account.id;
              }
              const email = record.commit?.author?.email;
              return typeof email === "string" && this.authorEmails.get(account.id)?.has(email.trim().toLowerCase());
            })
            .map((record) => normalizeCommit(record, repository, account, observedAt)));
          if (fingerprint) {
            verified.add(fingerprint);
            // A complete traversal also covers any earlier heads on that
            // history, even if the tips themselves belong to another author.
            for (const record of records) if (typeof record.sha === "string") seen.add(record.sha);
          }
        } catch (error) {
          failures.push(collectionFailure(error, "commits", repository.repositoryId));
        }
      }
    });

    const uniqueEvents = deduplicateEvents(events);
    const scope = previous
      ? "Authored commits from live branches and repository activity, checked by repository and commit SHA"
      : `Commits${since ? " since " + since : ""} matching the authenticated account ID or its configured author emails from every live repository branch; duplicate SHAs across branches are counted once; unmatched authors are excluded`;
    return {
      batch: {
        events: uniqueEvents,
        coverage: {
          stream: "commits",
          completeness: "partial",
          source: "github_rest_v3",
          endpoint: "GET /repos/{owner}/{repo}/branches + GET /repos/{owner}/{repo}/commits"
            + (previous ? " + GET /repos/{owner}/{repo}/activity" : ""),
          observedAt,
          reason: failures.length === 0 ? scope
            : `Commit import completed with ${failures.length} failed history or repository request(s)`,
          ...dateRange(uniqueEvents),
        },
      },
      failures,
      ...(previous ? { verifiedHeads: [...verified].sort() } : {}),
    };
  }

  /** @deprecated Use importAllBranchCommits. Retained for API compatibility. */
  async importDefaultBranchCommits(
    account: GitHubAccount,
    repositories: readonly GitHubRepository[],
    input: GitHubCollectionInput = {},
  ): Promise<{ batch: CollectionBatch; failures: GitHubCollectionResult["failures"] }> {
    return await this.importAllBranchCommits(account, repositories, input);
  }

  async importRepositoryPushActivity(
    account: GitHubAccount,
    repositories: readonly GitHubRepository[],
    input: GitHubCollectionInput = {},
  ): Promise<{ batch: CollectionBatch; failures: GitHubCollectionResult["failures"] }> {
    const since = normalizeSince(input.since);
    const sinceMilliseconds = since === undefined ? undefined : Date.parse(since);
    const observedAt = this.now().toISOString();
    const events: AnyNormalizedEvent[] = [];
    const failures: GitHubCollectionResult["failures"] = [];

    await forEachRepository(repositories, async (repository) => {
      const endpoint = `repos/${encodePath(repository.owner)}/${encodePath(repository.name)}/activity?time_period=year&per_page=100`;
      try {
        const records = await this.client.getPaginated<GitHubRepositoryActivityRecord>(endpoint);
        events.push(
          ...records
            .map((record) => normalizeRepositoryActivity(record, repository, account, observedAt))
            .filter((event): event is NonNullable<typeof event> => event !== undefined)
            .filter(
              (event) =>
                sinceMilliseconds === undefined || Date.parse(event.occurredAt) >= sinceMilliseconds,
            ),
        );
      } catch (error) {
        failures.push(collectionFailure(error, "pushes", repository.repositoryId));
      }
    });

    const uniqueEvents = deduplicateEvents(events);
    return {
      batch: {
        events: uniqueEvents,
        coverage: {
          stream: "pushes",
          completeness: "partial",
          source: "github_rest_v3",
          endpoint: "GET /repos/{owner}/{repo}/activity",
          observedAt,
          reason:
            failures.length === 0
              ? since === undefined
                ? "One year of repository push, force-push, branch-creation, and branch-deletion activity by the authenticated account"
                : `Repository push, force-push, branch-creation, and branch-deletion activity by the authenticated account since ${since}`
              : `Repository push activity completed with ${failures.length} failed repository request(s)`,
          ...dateRange(uniqueEvents),
        },
      },
      failures,
    };
  }

  async importRecentPushObservations(
    account: GitHubAccount,
    repositories: readonly GitHubRepository[],
    input: GitHubCollectionInput = {},
  ): Promise<CollectionBatch> {
    return (await this.importRepositoryPushActivity(account, repositories, input)).batch;
  }

  async collect(input: GitHubCollectionInput = {}): Promise<GitHubCollectionResult> {
    commitSince(input);
    const account = await this.getAuthenticatedAccount();
    const discovered = await this.discoverRepositories(account);
    let pushes;
    try {
      pushes = await this.importRepositoryPushActivity(account, discovered.repositories, input);
    } catch (error) {
      const coverage: CollectionCoverage = {
        stream: "pushes",
        completeness: "unavailable",
        source: "github_rest_v3",
        endpoint: "GET /repos/{owner}/{repo}/activity",
        observedAt: this.now().toISOString(),
        reason: "Repository push activity could not be collected",
      };
      pushes = { batch: { events: [], coverage }, failures: [collectionFailure(error, "pushes")] };
    }

    const commits = await this.importAllBranchCommits(
      account, discovered.repositories, input, input.verifiedHeads === undefined ? [] : pushes.batch.events,
    );
    return {
      account,
      repositories: discovered.repositories,
      ...(commits.verifiedHeads ? { verifiedHeads: commits.verifiedHeads } : {}),
      events: deduplicateEvents([
        ...discovered.batch.events,
        ...commits.batch.events,
        ...pushes.batch.events,
      ]),
      coverage: [discovered.batch.coverage, commits.batch.coverage, pushes.batch.coverage],
      failures: [...commits.failures, ...pushes.failures],
    };
  }
}
