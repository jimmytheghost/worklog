import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep, toNamespacedPath } from "node:path";

import { deduplicateEvents, type AnyNormalizedEvent } from "@agent-dashboard/domain";

import { sanitizedReadError } from "./errors.js";
import {
  normalizeSessionCompleted,
  normalizeSessionActivity,
  normalizeSessionStateObserved,
  normalizeSessionStarted,
  normalizeSpawned,
  normalizeTaskStarted,
  normalizeUsage,
} from "./normalize.js";
import { resolveCodexPaths, sourceInstanceId } from "./paths.js";
import { activityMinute, readRolloutMetadata } from "./rollout.js";
import type { RolloutEvidence } from "./rollout-evidence.js";
import { earlierArchives, reconcileRollouts } from "./token-recovery.js";
import { readCodexIndex } from "./sqlite.js";
import type {
  CodexCollectionResult,
  CodexCollectionWarning,
  CodexCollectorOptions,
  CodexSessionMetadata,
  CodexSessionStatus,
  CodexThreadRecord,
  CodexTurnRecord,
  ResolvedCodexEdge,
  RolloutMetadata,
  SourceSchemaDescription,
} from "./types.js";

const DEFAULT_STALE_EDGE_MS = 24 * 60 * 60 * 1_000;

function stableSchemaFingerprint(
  state: SourceSchemaDescription,
  history: SourceSchemaDescription | undefined,
): string {
  const canonical = JSON.stringify({ state, history: history ?? null });
  return createHash("sha256").update(canonical).digest("hex");
}

function sourceFormatVersion(fingerprint: string): string {
  return `codex-local-experimental-v1.${fingerprint.slice(0, 16)}`;
}

function normalizeStatus(status: string | undefined): CodexSessionStatus {
  switch (status?.toLowerCase()) {
    case "completed":
    case "complete":
    case "success":
      return "completed";
    case "failed":
    case "error":
      return "failed";
    case "cancelled":
    case "canceled":
      return "cancelled";
    case "interrupted":
    case "aborted":
      return "interrupted";
    case "running":
    case "active":
    case "in_progress":
    case "inprogress":
    case "open":
      return "active";
    default:
      return "unknown";
  }
}

function chooseTerminal(
  turn: CodexTurnRecord | undefined,
  rollout: RolloutMetadata,
): { status: CodexSessionStatus; at?: string; duration?: number } {
  const turnStatus = normalizeStatus(turn?.status);
  if (turn !== undefined && turnStatus !== "unknown") {
    return {
      status: turnStatus,
      ...(turnStatus === "active" || turn.completedAt === undefined ? {} : { at: turn.completedAt }),
      ...(turnStatus === "active" || turn.durationMilliseconds === undefined
        ? {}
        : { duration: turn.durationMilliseconds }),
    };
  }
  if (rollout.terminalStatus !== undefined) {
    return {
      status: rollout.terminalStatus,
      ...(rollout.terminalAt === undefined ? {} : { at: rollout.terminalAt }),
      ...(rollout.terminalDurationMilliseconds === undefined
        ? {}
        : { duration: rollout.terminalDurationMilliseconds }),
    };
  }
  return { status: turnStatus };
}

// Codex can emit a null usage notification immediately before an interruption.
// The index corroborates the interruption, but its initial zero is not a usage reading.
function interruptedWithoutUsage(
  thread: CodexThreadRecord,
  turn: CodexTurnRecord | undefined,
  rollout: RolloutMetadata,
): boolean {
  const observed = rollout.latestTokenObservation?.observedAt;
  return thread.indexedTokens === 0 && rollout.onlyNullTokenInfo === true && rollout.malformedMetadataLines === 0 &&
    rollout.terminalStatus === "interrupted" && turn?.status === "interrupted" &&
    turn.startedAt !== undefined && turn.completedAt !== undefined && rollout.terminalAt !== undefined &&
    observed !== undefined && turn.startedAt <= observed && observed <= rollout.terminalAt &&
    // The turn index stores seconds, while the rollout preserves milliseconds.
    turn.completedAt.slice(0, 19) === rollout.terminalAt.slice(0, 19);
}

function insideRoot(root: string, path: string): boolean {
  const child = relative(toNamespacedPath(root), toNamespacedPath(path));
  return child !== "" && child !== ".." && !child.startsWith(".." + sep) && !isAbsolute(child);
}

function safeRolloutPath(root: string, thread: CodexThreadRecord): string | undefined {
  const indexedPath = thread.rolloutPath;
  if (!indexedPath) return undefined;
  const indexed = resolve(root, indexedPath);
  if (!insideRoot(root, indexed)) return undefined;
  // Codex may archive the file without changing the indexed .jsonl path.
  // Select a single source even while both copies exist.
  if (indexed.endsWith(".jsonl") && !existsSync(indexed)) {
    if (existsSync(indexed + ".zst")) return indexed + ".zst";
    // An archived thread can retain its old dated path after Codex moves it.
    // Never search by session ID alone: earlier rollouts can reuse the ID.
    if (thread.archived && insideRoot(resolve(root, "sessions"), indexed)) {
      const moved = resolve(root, "archived_sessions", basename(indexed) + ".zst");
      if (existsSync(moved)) return moved;
    }
  }
  return indexed;
}

function resolveEdges(
  rawEdges: ReadonlyArray<{ parentSessionId: string; childSessionId: string; reportedStatus: string }>,
  sessions: ReadonlyMap<string, CodexSessionMetadata>,
  now: Date,
  staleAfterMilliseconds: number,
): ResolvedCodexEdge[] {
  return rawEdges.map((edge) => {
    const child = sessions.get(edge.childSessionId);
    const reported = edge.reportedStatus.toLowerCase();
    const reportedOpen = reported === "open" || reported === "running" || reported === "active";
    if (!reportedOpen) {
      return { ...edge, resolvedStatus: reported === "closed" ? "closed" : "unknown" };
    }
    if (
      child !== undefined &&
      ["completed", "failed", "cancelled", "interrupted"].includes(child.status)
    ) {
      return {
        ...edge,
        resolvedStatus: "stale",
        reason: "Indexed edge is open but the child session is terminal",
      };
    }
    if (
      child !== undefined &&
      now.getTime() - Date.parse(child.updatedAt) > staleAfterMilliseconds
    ) {
      return {
        ...edge,
        resolvedStatus: "stale",
        reason: "Indexed edge is open but has exceeded the stale threshold",
      };
    }
    return { ...edge, resolvedStatus: "open" };
  });
}

export class CodexCollector {
  private readonly options: CodexCollectorOptions;
  // Only allowlisted metadata is cached; file content is never retained.
  private readonly rolloutCache = new Map<string, { fingerprint: string; metadata: RolloutMetadata; evidence: RolloutEvidence }>();

  constructor(options: CodexCollectorOptions = {}) {
    this.options = options;
  }

  async collect(): Promise<CodexCollectionResult> {
    try {
      return await this.collectInternal();
    } catch (error) {
      throw sanitizedReadError(error);
    }
  }

  private async collectInternal(): Promise<CodexCollectionResult> {
    const paths = resolveCodexPaths(this.options);
    const now = this.options.now?.() ?? new Date();
    const observedAt = now.toISOString();
    const sourceId = sourceInstanceId(paths.root);
    const index = readCodexIndex(paths.stateDatabase, paths.historyDatabase);
    const schemaFingerprint = stableSchemaFingerprint(index.stateSchema, index.historySchema);
    const formatVersion = sourceFormatVersion(schemaFingerprint);
    const latestTurns = new Map(index.latestTurns.map((turn) => [turn.threadId, turn]));
    const rolloutBySession = new Map<string, RolloutMetadata>();
    const warnings: CodexCollectionWarning[] = [];
    let rolloutFilesRead = 0;
    let malformedMetadataLines = 0;
    let sessionsMissingCounters = 0;

    const realRoot = realpathSync.native(paths.root);
    const rolloutPaths = index.threads.map(thread => safeRolloutPath(paths.root, thread));
    const indexedPaths = new Set(rolloutPaths);
    const candidates = await earlierArchives(paths.root, index, indexedPaths);
    const indexed = new Map<string, RolloutEvidence>();
    const earlier: Array<{ id: string; evidence: RolloutEvidence }> = [];
    for (const path of candidates.keys()) indexedPaths.add(path);
    for (const path of this.rolloutCache.keys()) {
      if (!indexedPaths.has(path)) this.rolloutCache.delete(path);
    }
    const read = async (path: string, thread: CodexThreadRecord) => {
      if (!insideRoot(realRoot, realpathSync.native(path))) throw new Error("Rollout outside root");
      const fingerprint = async () => {
        const file = await stat(path, { bigint: true });
        if (!file.isFile()) throw new Error("Rollout is not a regular file");
        return [thread.id, thread.createdAt, file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(":");
      };
      const before = await fingerprint();
      const cached = this.rolloutCache.get(path);
      if (cached?.fingerprint === before) return cached;
      this.rolloutCache.delete(path);
      let evidence: RolloutEvidence | undefined;
      const metadata = await readRolloutMetadata(path, thread.id, thread.createdAt, value => { evidence = value; });
      rolloutFilesRead++;
      // Only a stable read can support a correction or be reused on another scan.
      if (evidence && before === await fingerprint()) {
        this.rolloutCache.set(path, { fingerprint: before, metadata, evidence });
        return { metadata, evidence };
      }
      return { metadata, evidence: undefined };
    };

    for (const [i, thread] of index.threads.entries()) {
      const rolloutPath = rolloutPaths[i];
      if (rolloutPath === undefined) {
        warnings.push({
          code: thread.rolloutPath ? "rollout_outside_root" : "rollout_missing",
          sessionId: thread.id,
          message: thread.rolloutPath
            ? "Indexed rollout path is outside the configured Codex data root"
            : "Indexed rollout metadata file is unavailable",
        });
        rolloutBySession.set(thread.id, {
          malformedMetadataLines: 0,
          missingCumulativeCounters: false,
        });
        continue;
      }
      if (!existsSync(rolloutPath)) {
        this.rolloutCache.delete(rolloutPath);
        warnings.push({
          code: "rollout_missing",
          sessionId: thread.id,
          message: "Indexed rollout metadata file is unavailable",
        });
        rolloutBySession.set(thread.id, {
          malformedMetadataLines: 0,
          missingCumulativeCounters: false,
        });
        continue;
      }
      try {
        const { metadata, evidence } = await read(rolloutPath, thread);
        if (evidence) indexed.set(thread.id, evidence);
        rolloutBySession.set(thread.id, metadata);
        malformedMetadataLines += metadata.malformedMetadataLines;
        if (
          metadata.latestTokenObservation !== undefined &&
          !metadata.latestTokenObservation.countersAvailable
        ) {
          sessionsMissingCounters += 1;
          // Keep the unknown minute and the coverage gap even on a successful sync.
          if (evidence && interruptedWithoutUsage(thread, latestTurns.get(thread.id), metadata)) continue;
          warnings.push({
            code: "missing_counters",
            sessionId: thread.id,
            message: "Cumulative token counters are incomplete and marked unavailable",
          });
        }
      } catch {
        this.rolloutCache.delete(rolloutPath);
        warnings.push({
          code: "rollout_unreadable",
          sessionId: thread.id,
          message: "Rollout metadata could not be read",
        });
        rolloutBySession.set(thread.id, {
          malformedMetadataLines: 0,
          missingCumulativeCounters: false,
        });
      }
    }

    const byId = new Map(index.threads.map(thread => [thread.id, thread]));
    for (const [path, id] of candidates) {
      const thread = byId.get(id);
      if (!thread || !indexed.has(id)) continue;
      try {
        const { evidence } = await read(path, thread);
        if (evidence) earlier.push({ id, evidence });
      } catch {
        // An unverified predecessor cannot invalidate the indexed rollout.
        this.rolloutCache.delete(path);
      }
    }
    reconcileRollouts(index, rolloutBySession, indexed, earlier);

    const rawEdgeMap = new Map(
      index.spawnEdges.map((edge) => [`${edge.parentSessionId}\u0000${edge.childSessionId}`, edge]),
    );
    for (const thread of index.threads) {
      const childSessionId = thread.id;
      const parentSessionId = thread.indexedParentSessionId ?? rolloutBySession.get(childSessionId)?.parentSessionId;
      if (parentSessionId === undefined) continue;
      const edgeKey = `${parentSessionId}\u0000${childSessionId}`;
      if (!rawEdgeMap.has(edgeKey)) {
        rawEdgeMap.set(edgeKey, {
          parentSessionId,
          childSessionId,
          reportedStatus: "unknown",
        });
      }
    }
    const rawEdges = [...rawEdgeMap.values()];
    const indexedParent = new Map(rawEdges.map((edge) => [edge.childSessionId, edge.parentSessionId]));
    const sessions = index.threads.map((thread): CodexSessionMetadata => {
      const rollout = rolloutBySession.get(thread.id)!;
      const terminal = chooseTerminal(latestTurns.get(thread.id), rollout);
      const parentSessionId = indexedParent.get(thread.id) ?? rollout.parentSessionId;
      return {
        sourceSessionId: thread.id,
        startedAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        status: terminal.status,
        ...(thread.model === undefined ? {} : { model: thread.model }),
        reasoningEffort: thread.reasoningEffort,
        agentRole: parentSessionId !== undefined ? "subagent" : thread.internalSubagent ? "unknown" : "primary",
        ...(parentSessionId === undefined ? {} : { parentSessionId }),
        workspaceIdentityHash: thread.workspaceIdentityHash,
        ...(thread.repositorySlug === undefined ? {} : { repositorySlug: thread.repositorySlug }),
        ...(thread.repositoryConflict ? { repositoryConflict: true as const } : {}),
        ...(thread.indexedTokens === undefined ? {} : { indexedTokens: thread.indexedTokens }),
      };
    });
    const sessionMap = new Map(sessions.map((session) => [session.sourceSessionId, session]));
    const edges = resolveEdges(
      rawEdges,
      sessionMap,
      now,
      this.options.staleEdgeAfterMilliseconds ?? DEFAULT_STALE_EDGE_MS,
    );
    const context = { sourceInstanceId: sourceId, sourceFormatVersion: formatVersion, observedAt };
    const events: AnyNormalizedEvent[] = [];

    for (const session of sessions) {
      events.push(normalizeTaskStarted(session, context), normalizeSessionStarted(session, context));
      const rollout = rolloutBySession.get(session.sourceSessionId)!;
      const terminal = chooseTerminal(latestTurns.get(session.sourceSessionId), rollout);
      events.push(normalizeSessionStateObserved(session, terminal.duration, context));
      if (terminal.at !== undefined && session.status !== "active" && session.status !== "unknown") {
        events.push(normalizeSessionCompleted(session, terminal.at, terminal.duration, context));
      }
      if (rollout.latestTokenObservation !== undefined) {
        events.push(normalizeUsage(session, rollout.latestTokenObservation, context));
      }
      if (session.agentRole !== "unknown") {
        const minutes = new Set(rollout.activityMinutes);
        for (const instant of index.turnActivity.get(session.sourceSessionId) ?? []) {
          minutes.add(activityMinute(instant));
        }
        if (minutes.size === 0) minutes.add(activityMinute(session.startedAt));
        for (const minute of minutes) {
          events.push(normalizeSessionActivity(session.sourceSessionId, session.agentRole, minute, context));
        }
      }
    }

    for (const edge of edges) {
      const child = sessionMap.get(edge.childSessionId);
      if (child !== undefined) events.push(normalizeSpawned(edge, child.startedAt, context));
    }

    const usageSnapshotsObserved = events.filter(
      (event) => event.eventType === "codex.usage.recorded",
    ).length;
    return {
      sourceInstanceId: sourceId,
      sourceFormatVersion: formatVersion,
      schemaFingerprint,
      tokenBuckets: sessions.flatMap(({ sourceSessionId }) =>
        (rolloutBySession.get(sourceSessionId)?.tokenBuckets ?? []).map(bucket => ({ ...bucket, sessionId: sourceSessionId }))),
      sessions,
      edges,
      events: deduplicateEvents(events),
      coverage: {
        source: "codex_local_experimental",
        supported: false,
        completeness: "partial",
        observedAt,
        schemaFingerprint,
        sourceFormatVersion: formatVersion,
        threadsObserved: sessions.length,
        rolloutFilesRead,
        usageSnapshotsObserved,
        sessionsMissingCounters,
        malformedMetadataLines,
        reason: "Experimental metadata-only adapter over undocumented local Codex formats",
      },
      warnings,
    };
  }
}
