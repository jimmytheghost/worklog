import {
  GitHubCollectorError,
  type GitHubCollectionResult,
  type GitHubCollector,
  type GitHubCollectorErrorCode,
} from "@agent-dashboard/collector-github";
import type { Completeness } from "@agent-dashboard/domain";
import type { Storage } from "@agent-dashboard/storage";

import type { ServiceEventHub } from "./events.js";

export const GITHUB_SOURCE_ID = "github:primary";
const EXPECTED_SYNC_INTERVAL_MS = 15 * 60 * 1_000;
const STREAMS = ["repositories", "commits", "pushes"] as const;
// A time cursor cannot prove that a newly pushed, older commit was seen.
// The first pass after an upgrade or an author identity change starts empty.
const CURSOR_ADAPTER = "github-gh-api:heads-v1";

function verifiedHeads(cursor: unknown): string[] {
  if (!cursor || typeof cursor !== "object" || !("verifiedHeads" in cursor)) return [];
  const heads = cursor.verifiedHeads;
  return Array.isArray(heads) && heads.every(head => typeof head === "string" && /^[0-9a-f]{64}$/.test(head))
    ? heads : [];
}

type StoragePort = Pick<
  Storage,
  | "upsertSource"
  | "upsertProject"
  | "insertEvents"
  | "getCoverage"
  | "upsertCoverage"
  | "getSyncCursor"
  | "setSyncCursor"
>;

export type GitHubCollectorPort = Pick<GitHubCollector, "collect"> & Partial<Pick<GitHubCollector, "identityKey">>;

export type GitHubSyncState = {
  status: "idle" | "running" | "succeeded" | "partial" | "failed";
  startedAt?: string;
  completedAt?: string;
  insertedEvents?: number;
  ignoredEvents?: number;
  repositories?: number;
  failures?: Array<{ stream: string; code: GitHubCollectorErrorCode; message: string }>;
  error?: { code: GitHubCollectorErrorCode; message: string };
};

const SAFE_FAILURE_MESSAGES: Record<GitHubCollectorErrorCode, string> = {
  invalid_input: "GitHub synchronization input is invalid",
  gh_unavailable: "GitHub CLI is unavailable",
  authentication_failed: "GitHub CLI authentication is required",
  api_failed: "GitHub API request failed",
  malformed_response: "GitHub returned an invalid response",
};

function safeFailure(code: GitHubCollectorErrorCode) {
  return { code, message: SAFE_FAILURE_MESSAGES[code] };
}

function thrownFailure(error: unknown) {
  const code: GitHubCollectorErrorCode =
    error instanceof GitHubCollectorError ? error.code : "api_failed";
  return safeFailure(code);
}

function coverageKey(stream: (typeof STREAMS)[number]): string {
  return `${GITHUB_SOURCE_ID}:${stream}`;
}

export class GitHubSyncCoordinator {
  #activeSync: Promise<GitHubSyncState> | undefined;
  #state: GitHubSyncState = { status: "idle" };

  constructor(
    private readonly storage: StoragePort,
    private readonly collector: GitHubCollectorPort,
    private readonly events: ServiceEventHub,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get state(): GitHubSyncState {
    return this.#state;
  }

  sync(): Promise<GitHubSyncState> {
    if (this.#activeSync !== undefined) return this.#activeSync;
    this.#activeSync = this.#run().finally(() => {
      this.#activeSync = undefined;
    });
    return this.#activeSync;
  }

  async #run(): Promise<GitHubSyncState> {
    const startedAt = this.now().toISOString();
    this.#setState({ status: "running", startedAt });
    const cursorAdapter = this.collector.identityKey === undefined
      ? CURSOR_ADAPTER
      : `${CURSOR_ADAPTER}:${this.collector.identityKey}`;

    let result: GitHubCollectionResult;
    try {
      const cursor = this.storage.getSyncCursor(GITHUB_SOURCE_ID, cursorAdapter);
      result = await this.collector.collect({ verifiedHeads: verifiedHeads(cursor) });
    } catch (error) {
      const completedAt = this.now().toISOString();
      const failure = thrownFailure(error);
      const state: GitHubSyncState = {
        status: "failed",
        startedAt,
        completedAt,
        error: failure,
      };
      this.#setState(state);
      return state;
    }

    let inserted: { inserted: number; ignored: number };
    const completedAt = this.now().toISOString();
    try {
      this.storage.upsertSource(
        {
          id: GITHUB_SOURCE_ID,
          system: "github",
          immutableSourceId: result.account.id,
          displayName: result.account.login,
        },
        startedAt,
      );

      for (const repository of result.repositories) {
        this.storage.upsertProject(
          {
            id: repository.repositoryId,
            sourceId: GITHUB_SOURCE_ID,
            immutableSourceId: repository.id,
            name: repository.name,
            owner: repository.owner,
            defaultBranch: repository.defaultBranch,
            visibility: repository.visibility,
          },
          startedAt,
        );
      }

      // Storage validates the complete batch first and commits normalized events atomically.
      inserted = this.storage.insertEvents(result.events);
      this.#recordCoverage(result, completedAt);
      if (result.failures.length === 0) {
        // Save only after the observations are durable. A partial pass retries
        // from the previous set, including any ref that moved during collection.
        this.storage.setSyncCursor(
          { sourceId: GITHUB_SOURCE_ID, adapterName: cursorAdapter, cursor: { verifiedHeads: verifiedHeads(result) } },
          completedAt,
        );
      }
    } catch {
      const state: GitHubSyncState = {
        status: "failed",
        startedAt,
        completedAt,
        error: safeFailure("api_failed"),
      };
      this.#setState(state);
      return state;
    }

    const failures = result.failures.map(({ stream, code }) => ({
      stream,
      ...safeFailure(code),
    }));
    const state: GitHubSyncState = {
      status: failures.length === 0 ? "succeeded" : "partial",
      startedAt,
      completedAt,
      insertedEvents: inserted.inserted,
      ignoredEvents: inserted.ignored,
      repositories: result.repositories.length,
      failures,
    };
    this.#setState(state);
    return state;
  }

  #recordCoverage(result: GitHubCollectionResult, completedAt: string): void {
    for (const stream of STREAMS) {
      const collected = result.coverage.find((item) => item.stream === stream);
      const failures = result.failures.filter((failure) => failure.stream === stream);
      const existing = this.storage.getCoverage(coverageKey(stream), this.now());
      const completeness: Completeness = collected?.completeness ?? "unavailable";
      const succeeded = collected !== undefined && completeness !== "unavailable" && failures.length === 0;
      const safeErrors = [...new Set(failures.map(({ code }) => SAFE_FAILURE_MESSAGES[code]))];
      // Unchanged heads yield no rows, and a newly recovered branch can
      // predate the last import. Preserve the extent of retained observations.
      const starts = [existing?.coverageStart, collected?.coverageStart].filter((date): date is string => !!date);
      const ends = [existing?.coverageEnd, collected?.coverageEnd].filter((date): date is string => !!date);
      const coverageStart = starts.sort().at(0);
      const coverageEnd = ends.sort().at(-1);

      this.storage.upsertCoverage(
        {
          coverageKey: coverageKey(stream),
          sourceId: GITHUB_SOURCE_ID,
          metric: stream,
          completeness,
          ...(coverageStart === undefined ? {} : { coverageStart }),
          ...(coverageEnd === undefined ? {} : { coverageEnd }),
          coverageReason: collected?.reason ?? "GitHub stream could not be collected",
          lastAttemptedAt: completedAt,
          ...(succeeded
            ? { lastSucceededAt: collected.observedAt }
            : existing?.lastSucceededAt === undefined
              ? {}
              : { lastSucceededAt: existing.lastSucceededAt }),
          ...(safeErrors.length === 0 ? {} : { latestError: safeErrors.join("; ") }),
          expectedSyncIntervalMs: EXPECTED_SYNC_INTERVAL_MS,
        },
        completedAt,
      );
    }
  }

  #setState(state: GitHubSyncState): void {
    this.#state = state;
    this.events.publish({ event: "github-sync", data: { ...state } });
  }
}
