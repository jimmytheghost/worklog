import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

import BetterSqlite3 from "better-sqlite3";

import { CodexCollectorError, sanitizedReadError } from "./errors.js";
import { workspaceIdentityHash } from "./paths.js";
import type {
  CodexIndexSnapshot,
  CodexSpawnEdgeRecord,
  CodexThreadRecord,
  CodexTurnRecord,
  SourceSchemaDescription,
  TurnEvidence,
} from "./types.js";

const REQUIRED_THREAD_COLUMNS = ["id", "rollout_path", "created_at", "updated_at", "cwd"];

// Undefined means no remote. Null means a remote exists but cannot be trusted.
// Never pass a raw URL, path, query string or embedded credential to the ledger.
function repositorySlug(remote: unknown): string | undefined | null {
  if (remote == null || remote === "") return undefined;
  if (typeof remote !== "string") return null;
  const match = /^(?:https?:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([a-z0-9-]+)\/([a-z0-9_.-]+?)(?:\.git)?$/i.exec(remote);
  if (!match || match[2] === "." || match[2] === "..") return null;
  return `${match[1]}/${match[2]}`;
}

function checkoutSlug(workspace: string): string | undefined | null {
  if (!workspace || !existsSync(workspace)) return undefined;
  try {
    return repositorySlug(execFileSync("git", ["-C", workspace, "config", "--local", "--get", "remote.origin.url"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1_000,
      windowsHide: true,
    }).trim());
  } catch {
    return undefined;
  }
}

function schemaDescription(database: BetterSqlite3.Database): SourceSchemaDescription {
  const userVersion = database.pragma("user_version", { simple: true }) as number;
  const tableRows = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all() as Array<{ name: string }>;
  const tables: Record<string, string[]> = {};
  for (const { name } of tableRows) {
    if (!/^[A-Za-z0-9_]+$/.test(name)) continue;
    const columns = database.pragma(`table_info(${name})`) as Array<{ name: string }>;
    tables[name] = columns.map((column) => column.name).sort();
  }
  return { userVersion, tables };
}

function optionalColumn(columns: ReadonlySet<string>, name: string, fallback = "NULL"): string {
  return columns.has(name) ? name : `${fallback} AS ${name}`;
}

function instantFromEpoch(value: unknown, millisecondsValue?: unknown): string {
  const milliseconds =
    typeof millisecondsValue === "number"
      ? millisecondsValue
      : typeof value === "number"
        ? value * 1_000
        : Number.NaN;
  if (!Number.isFinite(milliseconds)) {
    throw new CodexCollectorError("unsupported_schema", "Codex index contains an invalid timestamp");
  }
  return new Date(milliseconds).toISOString();
}

function openReadonly(filename: string): BetterSqlite3.Database {
  try {
    const database = new BetterSqlite3(filename, { readonly: true, fileMustExist: true });
    database.pragma("query_only = ON");
    return database;
  } catch (error) {
    throw sanitizedReadError(error);
  }
}

interface ThreadRow {
  id: unknown;
  rollout_path: unknown;
  archived: unknown;
  created_at: unknown;
  updated_at: unknown;
  cwd: unknown;
  git_origin_url: unknown;
  tokens_used: unknown;
  model: unknown;
  reasoning_effort: unknown;
  parent_thread_id: unknown;
  internal_subagent: unknown;
  created_at_ms: unknown;
  updated_at_ms: unknown;
}

function readThreads(database: BetterSqlite3.Database, schema: SourceSchemaDescription): CodexThreadRecord[] {
  const threadColumns = new Set(schema.tables.threads ?? []);
  const missing = REQUIRED_THREAD_COLUMNS.filter((column) =>
    !threadColumns.has(column) && !(column === "rollout_path" && threadColumns.has("tokens_used")));
  if (missing.length > 0) {
    throw new CodexCollectorError(
      "unsupported_schema",
      `Unsupported Codex thread index schema; missing ${missing.join(", ")}`,
    );
  }
  const subagent = threadColumns.has("source")
    ? "CASE WHEN json_valid(source) THEN json_type(source, '$.subagent') IS NOT NULL ELSE 0 END"
    : "0";
  const parent = threadColumns.has("source")
    ? "CASE WHEN json_valid(source) THEN json_extract(source, '$.subagent.thread_spawn.parent_thread_id') END"
    : "NULL";
  const sql = `SELECT id, ${optionalColumn(threadColumns, "rollout_path")}, created_at, updated_at, cwd,
    ${optionalColumn(threadColumns, "archived")},
    ${optionalColumn(threadColumns, "model")},
    ${optionalColumn(threadColumns, "git_origin_url")},
    ${optionalColumn(threadColumns, "tokens_used")},
    ${optionalColumn(threadColumns, "reasoning_effort")},
    (${parent}) AS parent_thread_id,
    (${subagent}) AS internal_subagent,
    ${optionalColumn(threadColumns, "created_at_ms")},
    ${optionalColumn(threadColumns, "updated_at_ms")}
    FROM threads ORDER BY created_at ASC, id ASC`;
  const rows = database.prepare(sql).all() as ThreadRow[];
  const repositoryByWorkspace = new Map<string, string | undefined | null>();
  return rows.map((row) => {
    if (
      typeof row.id !== "string" ||
      (typeof row.rollout_path !== "string" && !(row.rollout_path == null && threadColumns.has("tokens_used"))) ||
      typeof row.cwd !== "string"
    ) {
      throw new CodexCollectorError("unsupported_schema", "Codex thread index has invalid metadata");
    }
    if (!repositoryByWorkspace.has(row.cwd)) {
      repositoryByWorkspace.set(row.cwd, checkoutSlug(row.cwd));
    }
    const current = repositoryByWorkspace.get(row.cwd);
    const indexed = repositorySlug(row.git_origin_url);
    const conflict = current === null || indexed === null
      || (current && indexed && current.toLowerCase() !== indexed.toLowerCase());
    const slug = current ?? indexed;
    return {
      id: row.id,
      ...(typeof row.rollout_path === "string" && row.rollout_path ? { rolloutPath: row.rollout_path } : {}),
      ...(row.archived === 1 ? { archived: true as const } : {}),
      createdAt: instantFromEpoch(row.created_at, row.created_at_ms),
      updatedAt: instantFromEpoch(row.updated_at, row.updated_at_ms),
      workspaceIdentityHash: workspaceIdentityHash(row.cwd),
      ...(conflict ? { repositoryConflict: true as const } : slug ? { repositorySlug: slug } : {}),
      ...(typeof row.tokens_used === "number" && Number.isSafeInteger(row.tokens_used) && row.tokens_used >= 0
        ? { indexedTokens: row.tokens_used } : {}),
      ...(typeof row.model === "string" && row.model.length > 0 ? { model: row.model } : {}),
      reasoningEffort:
        typeof row.reasoning_effort === "string"
          ? normalizeReasoningEffort(row.reasoning_effort)
          : "unknown",
      ...(typeof row.parent_thread_id === "string" && row.parent_thread_id.length > 0
        ? { indexedParentSessionId: row.parent_thread_id }
        : row.internal_subagent === 1 ? { internalSubagent: true } : {}),
    };
  });
}

function normalizeReasoningEffort(value: string): CodexThreadRecord["reasoningEffort"] {
  return ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"].includes(value)
    ? (value as CodexThreadRecord["reasoningEffort"])
    : "unknown";
}

function readEdges(
  database: BetterSqlite3.Database,
  schema: SourceSchemaDescription,
): CodexSpawnEdgeRecord[] {
  const columns = new Set(schema.tables.thread_spawn_edges ?? []);
  if (!["parent_thread_id", "child_thread_id", "status"].every((column) => columns.has(column))) {
    return [];
  }
  return database
    .prepare(
      "SELECT parent_thread_id, child_thread_id, status FROM thread_spawn_edges ORDER BY parent_thread_id, child_thread_id",
    )
    .all()
    .flatMap((row) => {
      const value = row as Record<string, unknown>;
      return typeof value.parent_thread_id === "string" &&
        typeof value.child_thread_id === "string" &&
        typeof value.status === "string"
        ? [
            {
              parentSessionId: value.parent_thread_id,
              childSessionId: value.child_thread_id,
              reportedStatus: value.status,
            },
          ]
        : [];
    });
}

function turnProof(row: Record<string, unknown>): TurnEvidence | undefined {
  const { thread_id: threadId, status, rollout_ordinal: startOrdinal, rollout_end_ordinal: endOrdinal,
    started_at: startedAt, completed_at: completedAt } = row;
  if (typeof threadId !== "string" || !threadId.trim() ||
      (status !== "completed" && status !== "interrupted") ||
      typeof startOrdinal !== "number" || !Number.isSafeInteger(startOrdinal) || startOrdinal < 0 ||
      typeof endOrdinal !== "number" || !Number.isSafeInteger(endOrdinal) || endOrdinal <= startOrdinal ||
      typeof startedAt !== "number" || !Number.isSafeInteger(startedAt) || startedAt <= 0 ||
      typeof completedAt !== "number" || !Number.isSafeInteger(completedAt) || completedAt < startedAt) {
    return undefined;
  }
  return { threadId, status, startOrdinal, endOrdinal, startedAt, completedAt };
}

function readLatestTurns(
  filename: string | undefined,
): {
  turns: CodexTurnRecord[];
  activity: Map<string, string[]>;
  turnEvidence: Map<string, TurnEvidence>;
  schema?: SourceSchemaDescription;
} {
  const activity = new Map<string, string[]>();
  const turnEvidence = new Map<string, TurnEvidence>();
  if (filename === undefined) return { turns: [], activity, turnEvidence };
  const database = openReadonly(filename);
  try {
    const schema = schemaDescription(database);
    const columns = new Set(schema.tables.thread_turns ?? []);
    if (!["thread_id", "status", "rollout_ordinal"].every((column) => columns.has(column))) {
      return { turns: [], activity, turnEvidence, schema };
    }
    const seen = new Set<string>();
    const timestamps = database.prepare(`SELECT thread_id, status, rollout_ordinal,
      ${optionalColumn(columns, "turn_id")}, ${optionalColumn(columns, "rollout_end_ordinal")},
      ${optionalColumn(columns, "started_at")},
      ${optionalColumn(columns, "completed_at")} FROM thread_turns`);
    for (const raw of timestamps.iterate()) {
      const row = raw as Record<string, unknown>;
      // A turn ID must be unique across the whole history, even when the
      // conflicting row is incomplete or belongs to an unindexed thread.
      const id = row.turn_id;
      if (typeof id === "string" && id.trim()) {
        if (seen.has(id)) {
          turnEvidence.delete(id);
        } else {
          seen.add(id);
          const proof = turnProof(row);
          if (proof) turnEvidence.set(id, proof);
        }
      }
      if (typeof row.thread_id !== "string") continue;
      for (const value of [row.started_at, row.completed_at]) {
        if (typeof value !== "number" || value <= 0) continue;
        const instants = activity.get(row.thread_id) ?? [];
        instants.push(instantFromEpoch(value));
        activity.set(row.thread_id, instants);
      }
    }
    const sql = `SELECT thread_id, status,
      ${optionalColumn(columns, "started_at")},
      ${optionalColumn(columns, "completed_at")},
      ${optionalColumn(columns, "duration_ms")}
      FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY thread_id ORDER BY rollout_ordinal DESC) AS row_number
        FROM thread_turns
      ) WHERE row_number = 1 ORDER BY thread_id`;
    const rows = database.prepare(sql).all() as Array<Record<string, unknown>>;
    const turns = rows.flatMap((row): CodexTurnRecord[] => {
      if (typeof row.thread_id !== "string" || typeof row.status !== "string") return [];
      return [
        {
          threadId: row.thread_id,
          status: row.status,
          ...(typeof row.started_at === "number"
            ? { startedAt: instantFromEpoch(row.started_at) }
            : {}),
          ...(typeof row.completed_at === "number"
            ? { completedAt: instantFromEpoch(row.completed_at) }
            : {}),
          ...(typeof row.duration_ms === "number" && row.duration_ms >= 0
            ? { durationMilliseconds: row.duration_ms }
            : {}),
        },
      ];
    });
    return { turns, activity, turnEvidence, schema };
  } finally {
    database.close();
  }
}

export function readCodexIndex(
  stateDatabaseFilename: string,
  historyDatabaseFilename?: string,
): CodexIndexSnapshot {
  const stateDatabase = openReadonly(stateDatabaseFilename);
  try {
    const stateSchema = schemaDescription(stateDatabase);
    if (stateSchema.tables.threads === undefined) {
      throw new CodexCollectorError("unsupported_schema", "Unsupported Codex index: threads table missing");
    }
    const threads = readThreads(stateDatabase, stateSchema);
    const spawnEdges = readEdges(stateDatabase, stateSchema);
    const history = readLatestTurns(historyDatabaseFilename);
    return {
      threads,
      spawnEdges,
      latestTurns: history.turns,
      turnActivity: history.activity,
      turnEvidence: history.turnEvidence,
      stateSchema,
      ...(history.schema === undefined ? {} : { historySchema: history.schema }),
    };
  } catch (error) {
    throw sanitizedReadError(error);
  } finally {
    stateDatabase.close();
  }
}
