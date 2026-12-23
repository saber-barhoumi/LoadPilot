import { EventEmitter } from "node:events";
import {
  SERVER_LOG_LIMIT,
  type IterationStatus,
  type LogEntry,
  type RunConfig,
  type RunProgress,
  type RunSnapshot,
  type RunState,
  type ServerEvent,
} from "@loadpilot/shared";
import { StatsTracker } from "../lib/stats.js";
import type { BrowserSession, VisitResult } from "./browser.js";

const MIN_INTERVAL_MS = 2000;

export function classify(result: VisitResult, slowThresholdMs: number): IterationStatus {
  if (result.httpStatus !== null && result.httpStatus >= 400) return "http_error";
  if (result.error) return result.error.kind === "timeout" ? "timeout" : "network_error";
  return result.durationMs > slowThresholdMs ? "slow" : "success";
}

/** Interval ± jitter, never below 2 seconds. */
export function nextDelayMs(
  config: Pick<RunConfig, "intervalSec" | "jitterSec">,
  random: () => number = Math.random,
): number {
  const jitter = (random() * 2 - 1) * config.jitterSec;
  return Math.max(MIN_INTERVAL_MS, Math.round((config.intervalSec + jitter) * 1000));
}

/** The requested action does not fit the current state. */
export class RunConflictError extends Error {}

export type OpenBrowser = (config: RunConfig) => Promise<BrowserSession>;

interface Outcome {
  state: "completed" | "stopped" | "failed";
  reason: string | null;
}

/** Runs one test at a time and emits every change as an `event`. */
export class Runner extends EventEmitter<{ event: [ServerEvent] }> {
  #progress: RunProgress = { runId: null, state: "idle", completed: 0, total: 0, reason: null };
  #config: RunConfig | null = null;
  #stats = new StatsTracker();
  #logs: LogEntry[] = [];
  #nextLogId = 1;

  constructor(private readonly openBrowser: OpenBrowser) {
    super();
  }

  get active(): boolean {
    return ["running", "paused", "stopping"].includes(this.#progress.state);
  }

  snapshot(): RunSnapshot {
    return {
      ...this.#progress,
      config: this.#config,
      stats: this.#stats.snapshot(),
      logs: [...this.#logs],
    };
  }

  #update(change: Partial<RunProgress>): void {
    this.#progress = { ...this.#progress, ...change };
    this.emit("event", { type: "state", ...this.#progress });
  }

  #setState(state: RunState): void {
    if (this.#progress.state !== state) this.#update({ state });
  }

  #log(entry: Pick<LogEntry, "status" | "message"> & Partial<LogEntry>): void {
    const full: LogEntry = {
      iteration: null,
      httpStatus: null,
      durationMs: null,
      ...entry,
      id: this.#nextLogId++,
      timestamp: new Date().toISOString(),
    };
    this.#logs.push(full);
    if (this.#logs.length > SERVER_LOG_LIMIT) this.#logs.shift();
    this.emit("event", { type: "log", ...full });
  }
}
