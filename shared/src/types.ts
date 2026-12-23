// ---- Run configuration ----

export type SessionMode = "guest" | "saved";

export interface RunConfig {
  targetUrl: string;
  iterations: number;
  intervalSec: number;
  jitterSec: number;
  timeoutSec: number;
  slowThresholdMs: number;
  maxConsecutiveFailures: number;
  headless: boolean;
  sessionMode: SessionMode;
  /** Required when sessionMode is "saved". */
  sessionName?: string;
}

/** Inclusive limits. The server enforces them; the UI only mirrors them. */
export const RUN_LIMITS = {
  iterations: { min: 1, max: 1000 },
  intervalSec: { min: 2, max: 3600 },
  jitterSec: { min: 0, max: 5 },
  timeoutSec: { min: 1, max: 120 },
  slowThresholdMs: { min: 100, max: 120_000 },
  maxConsecutiveFailures: { min: 1, max: 50 },
} as const;

export const DEFAULT_RUN_CONFIG: RunConfig = {
  targetUrl: "http://localhost:3000",
  iterations: 100,
  intervalSec: 5,
  jitterSec: 1,
  timeoutSec: 15,
  slowThresholdMs: 3000,
  maxConsecutiveFailures: 5,
  headless: true,
  sessionMode: "guest",
};

// ---- Run state and WebSocket events ----

export type RunState =
  | "idle"
  | "running"
  | "paused"
  | "stopping"
  | "completed"
  | "stopped"
  | "failed";

export type IterationStatus = "success" | "slow" | "timeout" | "http_error" | "network_error";

export type LogStatus = IterationStatus | "info" | "warning" | "error";

export interface LogEntry {
  /** Increases by one per entry within a run. */
  id: number;
  timestamp: string;
  /** Null for messages that do not belong to an iteration. */
  iteration: number | null;
  status: LogStatus;
  httpStatus: number | null;
  durationMs: number | null;
  message: string;
}

export interface RunStats {
  successes: number;
  slow: number;
  failures: number;
  /** Average over successful and slow loads only; null until there is one. */
  avgLoadMs: number | null;
}

export interface RunProgress {
  runId: string | null;
  state: RunState;
  completed: number;
  total: number;
  /** Why the run ended, when it did not simply complete. */
  reason: string | null;
}

export interface RunSnapshot extends RunProgress {
  config: RunConfig | null;
  stats: RunStats;
  /** The most recent entries, oldest first. */
  logs: LogEntry[];
}

export type StateEvent = { type: "state" } & RunProgress;
export type LogEvent = { type: "log" } & LogEntry;
export type StatsEvent = { type: "stats" } & RunStats;
export type SnapshotEvent = { type: "snapshot" } & RunSnapshot;
export type ServerEvent = StateEvent | LogEvent | StatsEvent | SnapshotEvent;

/** Log lines the server replays on reconnect. */
export const SERVER_LOG_LIMIT = 200;
/** Log lines the UI keeps in memory. */
export const UI_LOG_LIMIT = 500;

// ---- Ownership verification, saved sessions and API errors ----

export const VERIFY_PATH = "/.well-known/loadpilot-verify.txt";

export interface VerifyTokenResponse {
  host: string;
  token: string;
  /** Where the token must be served. */
  url: string;
}

export interface VerifyCheckResponse {
  host: string;
  verified: boolean;
  message: string;
}

export const SESSION_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;

export interface SavedSession {
  name: string;
  /** The only host this session may be used on. */
  host: string;
  createdAt: string;
}

export interface SessionsResponse {
  sessions: SavedSession[];
  /** The recording currently waiting for the user, if any. */
  recording: { name: string; host: string } | null;
}

export interface ApiErrorBody {
  error: string;
  /** Validation messages keyed by field name. */
  fields?: Record<string, string>;
}
