import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.split("\n")[0]! : String(error);
}

function describe(result: VisitResult, status: IterationStatus): string {
  const text =
    status === "http_error"
      ? `Server returned HTTP ${result.httpStatus}`
      : (result.error?.message ?? (status === "slow" ? "Loaded slowly" : "Loaded"));
  const blocked = result.blockedRequests;
  return blocked === 0 ? text : `${text} (${blocked} request${blocked === 1 ? "" : "s"} to other hosts blocked)`;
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
  #finished: Promise<void> = Promise.resolve();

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

  /** Resolves once the current run has ended and its browser is cleaned up. */
  get finished(): Promise<void> {
    return this.#finished;
  }

  start(config: RunConfig): RunSnapshot {
    if (this.active) throw new RunConflictError("A run is already active.");
    this.#config = config;
    this.#stats = new StatsTracker();
    this.#logs = [];
    this.#nextLogId = 1;
    this.#update({
      runId: randomUUID(),
      state: "running",
      completed: 0,
      total: config.iterations,
      reason: null,
    });
    this.emit("event", { type: "stats", ...this.#stats.snapshot() });
    this.#log({ status: "info", message: `Starting ${config.iterations} loads of ${config.targetUrl}` });
    this.#finished = this.#execute(config);
    return this.snapshot();
  }

  async #execute(config: RunConfig): Promise<void> {
    let session: BrowserSession | undefined;
    let outcome: Outcome;
    try {
      session = await this.openBrowser(config);
      outcome = await this.#loop(session, config);
    } catch (error) {
      outcome = { state: "failed", reason: errorMessage(error) };
    }

    this.#setState("stopping");
    try {
      await session?.close();
    } catch (error) {
      this.#log({ status: "warning", message: `Browser cleanup failed: ${errorMessage(error)}` });
    }
    this.#log({
      status: outcome.state === "failed" ? "error" : "info",
      message: `Run ${outcome.state}${outcome.reason ? `: ${outcome.reason}` : ""}`,
    });
    this.#update({ state: outcome.state, reason: outcome.reason });
  }

  async #loop(session: BrowserSession, config: RunConfig): Promise<Outcome> {
    let consecutiveFailures = 0;
    for (let iteration = 1; ; iteration++) {
      const result = await session.visit(config.targetUrl, config.timeoutSec * 1000);
      const status = classify(result, config.slowThresholdMs);
      this.#record(iteration, result, status);

      if (result.httpStatus === 403 || result.httpStatus === 429) {
        const reason =
          result.httpStatus === 403
            ? "The server is refusing requests (HTTP 403)."
            : "The server is rate limiting requests (HTTP 429).";
        return { state: "failed", reason };
      }
      consecutiveFailures = status === "success" || status === "slow" ? 0 : consecutiveFailures + 1;
      if (consecutiveFailures >= config.maxConsecutiveFailures) {
        return { state: "failed", reason: `${consecutiveFailures} consecutive failures.` };
      }

      if (iteration === config.iterations) return { state: "completed", reason: null };
      await session.reset();
      await sleep(nextDelayMs(config));
    }
  }

  #record(iteration: number, result: VisitResult, status: IterationStatus): void {
    this.#stats.record(status, result.durationMs);
    this.#log({
      iteration,
      status,
      httpStatus: result.httpStatus,
      durationMs: result.durationMs,
      message: describe(result, status),
    });
    this.emit("event", { type: "stats", ...this.#stats.snapshot() });
    this.#update({ completed: iteration });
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
