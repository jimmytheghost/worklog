import type {
  AgentRole,
  AnyNormalizedEvent,
  Completeness,
  ReasoningEffort,
} from "@agent-dashboard/domain";

export type CodexSessionStatus =
  | "active"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "unknown";

export interface CodexThreadRecord {
  id: string;
  rolloutPath?: string;
  archived?: true;
  createdAt: string;
  updatedAt: string;
  workspaceIdentityHash: string;
  repositorySlug?: string;
  repositoryConflict?: true;
  /** Local-only cumulative reading. Never publish or assign a first reading to a date. */
  indexedTokens?: number;
  model?: string;
  reasoningEffort: ReasoningEffort;
  indexedParentSessionId?: string;
  internalSubagent?: boolean;
}

export interface CodexTurnRecord {
  threadId: string;
  status: string;
  startedAt?: string;
  completedAt?: string;
  durationMilliseconds?: number;
}

/** In-memory proof for one unambiguous turn. Times are source epoch seconds. */
export interface TurnEvidence {
  threadId: string;
  startOrdinal: number;
  endOrdinal: number;
  startedAt: number;
  completedAt: number;
  status: string;
}

export interface CodexSpawnEdgeRecord {
  parentSessionId: string;
  childSessionId: string;
  reportedStatus: string;
}

export interface CodexIndexSnapshot {
  threads: CodexThreadRecord[];
  latestTurns: CodexTurnRecord[];
  turnActivity: Map<string, string[]>;
  turnEvidence: Map<string, TurnEvidence>;
  spawnEdges: CodexSpawnEdgeRecord[];
  stateSchema: SourceSchemaDescription;
  historySchema?: SourceSchemaDescription;
}

export interface SourceSchemaDescription {
  userVersion: number;
  tables: Record<string, string[]>;
}

interface CumulativeTokenObservationBase {
  lineNumber: number;
  observedAt: string;
}

export interface AvailableCumulativeTokenObservation extends CumulativeTokenObservationBase {
  countersAvailable: true;
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
}

export interface UnavailableCumulativeTokenObservation extends CumulativeTokenObservationBase {
  countersAvailable: false;
}

export type CumulativeTokenObservation =
  | AvailableCumulativeTokenObservation
  | UnavailableCumulativeTokenObservation;

export interface TokenBucket {
  instant: string;
  tokens: number | null;
  partial: boolean;
  corrected?: true;
}

export interface RolloutMetadata {
  tokenBuckets?: TokenBucket[];
  latestTokenObservation?: CumulativeTokenObservation;
  activityMinutes?: string[];
  parentSessionId?: string;
  terminalStatus?: CodexSessionStatus;
  terminalAt?: string;
  terminalDurationMilliseconds?: number;
  malformedMetadataLines: number;
  missingCumulativeCounters: boolean;
  /** Every token event explicitly had null info. Omitted or malformed fields do not qualify. */
  onlyNullTokenInfo?: true;
}

export interface CodexSessionMetadata {
  sourceSessionId: string;
  startedAt: string;
  updatedAt: string;
  status: CodexSessionStatus;
  model?: string;
  reasoningEffort: ReasoningEffort;
  agentRole: AgentRole;
  parentSessionId?: string;
  workspaceIdentityHash: string;
  repositorySlug?: string;
  repositoryConflict?: true;
  /** Local-only cumulative reading. Never publish or assign a first reading to a date. */
  indexedTokens?: number;
}

export type ResolvedEdgeStatus = "open" | "closed" | "stale" | "unknown";

export interface ResolvedCodexEdge extends CodexSpawnEdgeRecord {
  resolvedStatus: ResolvedEdgeStatus;
  reason?: string;
}

export interface CodexCoverage {
  source: "codex_local_experimental";
  supported: false;
  completeness: Completeness;
  observedAt: string;
  schemaFingerprint: string;
  sourceFormatVersion: string;
  threadsObserved: number;
  rolloutFilesRead: number;
  usageSnapshotsObserved: number;
  sessionsMissingCounters: number;
  malformedMetadataLines: number;
  reason: string;
}

export type CodexCollectorErrorCode =
  | "source_missing"
  | "unsupported_schema"
  | "read_failed";

export interface CodexCollectionWarning {
  code: "rollout_missing" | "rollout_outside_root" | "rollout_unreadable" | "missing_counters";
  sessionId: string;
  message: string;
}

export interface CodexCollectionResult {
  tokenBuckets?: Array<TokenBucket & { sessionId: string }>;
  sourceInstanceId: string;
  sourceFormatVersion: string;
  schemaFingerprint: string;
  sessions: CodexSessionMetadata[];
  edges: ResolvedCodexEdge[];
  events: AnyNormalizedEvent[];
  coverage: CodexCoverage;
  warnings: CodexCollectionWarning[];
}

export interface CodexCollectorOptions {
  codexRoot?: string;
  stateDatabasePath?: string;
  historyDatabasePath?: string;
  now?: () => Date;
  staleEdgeAfterMilliseconds?: number;
}
