import {
  commitIdempotencyKey,
  githubPushIdempotencyKey,
  repositoryIdempotencyKey,
  type AnyNormalizedEvent,
  type NormalizedEvent,
} from "@agent-dashboard/domain";

import { GitHubCollectorError } from "./errors.js";
import type { GitHubAccount, GitHubRepository } from "./types.js";

export const ADAPTER_NAME = "github-gh-api";
export const ADAPTER_VERSION = "0.0.0";
export const SOURCE_FORMAT_VERSION = "rest.v3-2022-11-28";
const ZERO_SHA = /^0{40,64}$/;
const VALID_SHA = /^[0-9a-fA-F]{40,64}$/;

interface GitHubOwnerRecord {
  login?: unknown;
}

export interface GitHubRepositoryRecord {
  id?: unknown;
  name?: unknown;
  full_name?: unknown;
  owner?: GitHubOwnerRecord;
  default_branch?: unknown;
  private?: unknown;
  visibility?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
}

export interface GitHubCommitRecord {
  sha?: unknown;
  author?: { id?: unknown; login?: unknown } | null;
  html_url?: unknown;
  commit?: {
    author?: { date?: unknown; email?: unknown } | null;
    committer?: { date?: unknown } | null;
    message?: unknown;
  };
  parents?: Array<{ sha?: unknown }>;
}

export interface GitHubBranchRecord {
  name?: unknown;
  commit?: { sha?: unknown };
}

export interface GitHubRepositoryActivityRecord {
  id?: unknown;
  node_id?: unknown;
  activity_type?: unknown;
  actor?: unknown;
  ref?: unknown;
  before?: unknown;
  after?: unknown;
  timestamp?: unknown;
}

export interface GitHubPushEventRecord {
  id?: unknown;
  type?: unknown;
  actor?: { id?: unknown; login?: unknown };
  repo?: { id?: unknown; name?: unknown };
  payload?: {
    before?: unknown;
    head?: unknown;
    after?: unknown;
    ref?: unknown;
    push_id?: unknown;
    size?: unknown;
    commits?: Array<{ sha?: unknown }>;
  };
  public?: unknown;
  created_at?: unknown;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new GitHubCollectorError("malformed_response", `GitHub response is missing ${field}`);
  }
  return value;
}

function requiredId(value: unknown, field: string): string {
  if ((typeof value !== "number" && typeof value !== "string") || String(value).length === 0) {
    throw new GitHubCollectorError("malformed_response", `GitHub response is missing ${field}`);
  }
  return String(value);
}

function instant(value: unknown, field: string): string {
  const text = requiredString(value, field);
  if (Number.isNaN(Date.parse(text))) {
    throw new GitHubCollectorError("malformed_response", `GitHub response has invalid ${field}`);
  }
  return new Date(text).toISOString();
}

function normalizedSha(value: unknown): string | undefined {
  if (typeof value !== "string" || !VALID_SHA.test(value) || ZERO_SHA.test(value)) return undefined;
  return value.toLowerCase();
}

function commitSubject(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const subject = value.split(/\r\n?|\n/, 1)[0]?.trim().slice(0, 512);
  return subject === undefined || subject.length === 0 ? undefined : subject;
}

function canonicalCommitUrl(value: unknown, repository: GitHubRepository, sha: string): string {
  if (typeof value === "string") {
    try {
      const parsed = new URL(value);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        parsed.username = "";
        parsed.password = "";
        parsed.search = "";
        parsed.hash = "";
        return parsed.toString();
      }
    } catch {
      // Fall through to the stable github.com URL when GitHub omits or malforms html_url.
    }
  }
  return `https://github.com/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/commit/${sha}`;
}

export function githubRepositoryId(immutableId: string): string {
  return `github:${immutableId}`;
}

export function parseRepository(record: GitHubRepositoryRecord): GitHubRepository {
  const id = requiredId(record.id, "repository.id");
  const visibility = ["public", "private", "internal"].includes(String(record.visibility))
    ? (record.visibility as "public" | "private" | "internal")
    : typeof record.private === "boolean"
      ? record.private
        ? "private"
        : "public"
      : "unknown";

  return {
    id,
    repositoryId: githubRepositoryId(id),
    name: requiredString(record.name, "repository.name"),
    fullName: requiredString(record.full_name, "repository.full_name"),
    owner: requiredString(record.owner?.login, "repository.owner.login"),
    defaultBranch: requiredString(record.default_branch, "repository.default_branch"),
    visibility,
    isPrivate: record.private === true,
    createdAt: instant(record.created_at, "repository.created_at"),
    updatedAt: instant(record.updated_at, "repository.updated_at"),
  };
}

export function normalizeRepository(
  record: GitHubRepositoryRecord,
  account: GitHubAccount,
  observedAt: string,
): { repository: GitHubRepository; event: NormalizedEvent<"repository.discovered"> } {
  const repository = parseRepository(record);
  const idempotencyKey = repositoryIdempotencyKey("github", repository.id);
  return {
    repository,
    event: {
      eventId: idempotencyKey,
      eventType: "repository.discovered",
      schemaVersion: 1,
      entityType: "repository",
      entityId: repository.repositoryId,
      repositoryId: repository.repositoryId,
      occurredAt: repository.createdAt,
      occurredAtSource: "source",
      observedAt,
      sourceSystem: "github",
      sourceAccountId: account.id,
      sourceRecordId: repository.id,
      adapterName: ADAPTER_NAME,
      adapterVersion: ADAPTER_VERSION,
      sourceFormatVersion: SOURCE_FORMAT_VERSION,
      idempotencyKey,
      attribution: "unknown",
      confidence: "unknown",
      completeness: "complete",
      payload: {
        repositoryKey: repository.repositoryId,
        name: repository.name,
        owner: repository.owner,
        visibility: repository.visibility,
      },
    },
  };
}

export function normalizeCommit(
  record: GitHubCommitRecord,
  repository: GitHubRepository,
  account: GitHubAccount,
  observedAt: string,
): NormalizedEvent<"git.commit.discovered"> {
  const sha = normalizedSha(record.sha);
  if (sha === undefined) {
    throw new GitHubCollectorError("malformed_response", "GitHub response has invalid commit.sha");
  }
  const committerOccurredAt = instant(record.commit?.committer?.date, "commit.committer.date");
  const authorOccurredAt =
    record.commit?.author?.date === null || record.commit?.author?.date === undefined
      ? undefined
      : instant(record.commit.author.date, "commit.author.date");
  const parentShas = (record.parents ?? []).map((parent) => {
    const parentSha = normalizedSha(parent.sha);
    if (parentSha === undefined) {
      throw new GitHubCollectorError("malformed_response", "GitHub response has invalid parent.sha");
    }
    return parentSha;
  });
  const idempotencyKey = commitIdempotencyKey(repository.repositoryId, sha);
  const subject = commitSubject(record.commit?.message);
  const url = canonicalCommitUrl(record.html_url, repository, sha);

  return {
    eventId: idempotencyKey,
    eventType: "git.commit.discovered",
    schemaVersion: 1,
    entityType: "commit",
    entityId: `${repository.repositoryId}:commit:${sha}`,
    repositoryId: repository.repositoryId,
    occurredAt: committerOccurredAt,
    occurredAtSource: "source",
    observedAt,
    sourceSystem: "github",
    sourceAccountId: account.id,
    sourceRecordId: sha,
    adapterName: ADAPTER_NAME,
    adapterVersion: ADAPTER_VERSION,
    sourceFormatVersion: SOURCE_FORMAT_VERSION,
    idempotencyKey,
    attribution: "unknown",
    confidence: "unknown",
    completeness: "partial",
    payload: {
      sha,
      ...(subject === undefined ? {} : { subject }),
      url,
      ...(authorOccurredAt === undefined ? {} : { authorOccurredAt }),
      committerOccurredAt,
      parentShas,
    },
  };
}

export function normalizePush(
  record: GitHubPushEventRecord,
  account: GitHubAccount,
  observedAt: string,
): NormalizedEvent<"github.push.observed"> | undefined {
  if (record.type !== "PushEvent") return undefined;
  const actorId = requiredId(record.actor?.id, "event.actor.id");
  if (actorId !== account.id) return undefined;
  const eventId = requiredId(record.id, "event.id");
  const immutableRepositoryId = requiredId(record.repo?.id, "event.repo.id");
  const repositoryId = githubRepositoryId(immutableRepositoryId);
  const beforeSha = normalizedSha(record.payload?.before);
  const afterSha = normalizedSha(record.payload?.head ?? record.payload?.after);
  const commitShas = (record.payload?.commits ?? [])
    .map((commit) => normalizedSha(commit.sha))
    .filter((sha): sha is string => sha !== undefined);
  const occurredAt = instant(record.created_at, "event.created_at");
  const idempotencyKey = githubPushIdempotencyKey(account.id, eventId);
  const deleted =
    typeof record.payload?.head === "string" && ZERO_SHA.test(record.payload.head) ? true : undefined;

  return {
    eventId: idempotencyKey,
    eventType: "github.push.observed",
    schemaVersion: 1,
    entityType: "push",
    entityId: `${account.id}:github-event:${eventId}`,
    repositoryId,
    occurredAt,
    occurredAtSource: "source",
    observedAt,
    sourceSystem: "github",
    sourceAccountId: account.id,
    sourceRecordId: eventId,
    adapterName: ADAPTER_NAME,
    adapterVersion: ADAPTER_VERSION,
    sourceFormatVersion: SOURCE_FORMAT_VERSION,
    idempotencyKey,
    attribution: "unknown",
    confidence: "unknown",
    completeness: "partial",
    payload: {
      ref: requiredString(record.payload?.ref, "event.payload.ref"),
      activityKind:
        typeof record.payload?.before === "string" && ZERO_SHA.test(record.payload.before)
          ? "branch_creation"
          : deleted === true
            ? "branch_deletion"
            : "push",
      ...(beforeSha === undefined ? {} : { beforeSha }),
      ...(afterSha === undefined ? {} : { afterSha }),
      commitShas,
      membershipComplete: false,
      ...(deleted === undefined ? {} : { deleted }),
    },
  };
}

function activityActorMatches(actor: unknown, account: GitHubAccount): boolean {
  if (typeof actor === "string") return actor.toLowerCase() === account.login.toLowerCase();
  if (!actor || typeof actor !== "object") return false;
  const candidate = actor as { id?: unknown; login?: unknown };
  if ((typeof candidate.id === "number" || typeof candidate.id === "string") && String(candidate.id) === account.id) {
    return true;
  }
  return typeof candidate.login === "string" && candidate.login.toLowerCase() === account.login.toLowerCase();
}

export function branchName(record: GitHubBranchRecord): string {
  return requiredString(record.name, "branch.name");
}

export function branchTip(record: GitHubBranchRecord): string {
  const sha = normalizedSha(record.commit?.sha);
  if (!sha) throw new GitHubCollectorError("malformed_response", "GitHub returned an invalid branch tip");
  return sha;
}

export function normalizeRepositoryActivity(
  record: GitHubRepositoryActivityRecord,
  repository: GitHubRepository,
  account: GitHubAccount,
  observedAt: string,
): NormalizedEvent<"github.push.observed"> | undefined {
  if (
    record.activity_type !== "push" &&
    record.activity_type !== "force_push" &&
    record.activity_type !== "branch_creation" &&
    record.activity_type !== "branch_deletion"
  ) {
    return undefined;
  }
  if (!activityActorMatches(record.actor, account)) return undefined;

  const activityId = requiredId(record.id, "activity.id");
  const sourceRecordId = `activity:${activityId}`;
  const beforeSha = normalizedSha(record.before);
  const afterSha = normalizedSha(record.after);
  const idempotencyKey = githubPushIdempotencyKey(account.id, sourceRecordId);
  const deleted =
    record.activity_type === "branch_deletion" ||
    (typeof record.after === "string" && ZERO_SHA.test(record.after))
      ? true
      : undefined;

  return {
    eventId: idempotencyKey,
    eventType: "github.push.observed",
    schemaVersion: 1,
    entityType: "push",
    entityId: `${account.id}:github-activity:${activityId}`,
    repositoryId: repository.repositoryId,
    occurredAt: instant(record.timestamp, "activity.timestamp"),
    occurredAtSource: "source",
    observedAt,
    sourceSystem: "github",
    sourceAccountId: account.id,
    sourceRecordId,
    adapterName: ADAPTER_NAME,
    adapterVersion: ADAPTER_VERSION,
    sourceFormatVersion: SOURCE_FORMAT_VERSION,
    idempotencyKey,
    attribution: "unknown",
    confidence: "unknown",
    completeness: "partial",
    payload: {
      ref: requiredString(record.ref, "activity.ref"),
      activityKind: record.activity_type,
      ...(beforeSha === undefined ? {} : { beforeSha }),
      ...(afterSha === undefined ? {} : { afterSha }),
      commitShas: [],
      membershipComplete: false,
      ...(record.activity_type === "force_push" ? { forced: true } : {}),
      ...(deleted === undefined ? {} : { deleted }),
    },
  };
}

export function isPrivacySafeGitHubEvent(event: AnyNormalizedEvent): boolean {
  const forbiddenKey = /message|patch|diff|contents?|token|credential/i;
  const containsForbiddenKey = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(containsForbiddenKey);
    if (value === null || typeof value !== "object") return false;
    return Object.entries(value).some(([key, child]) => forbiddenKey.test(key) || containsForbiddenKey(child));
  };
  return !containsForbiddenKey(event);
}
