import { randomUUID } from "node:crypto";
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
  #session: BrowserSession | null = null;
  #pauseRequested = false;
  #stopRequested = false;
  /** Set only while waiting between iterations; calling it re-checks the requests above. */
  #wake: (() => void) | null = null;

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
    this.#pauseRequested = false;
    this.#stopRequested = false;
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

  /** Takes effect after the current iteration, or at once while waiting for the next. */
  pause(): RunSnapshot {
    if (this.#progress.state !== "running" || this.#pauseRequested) {
      throw new RunConflictError("There is no running test to pause.");
    }
    this.#pauseRequested = true;
    if (this.#wake) {
      this.#log({ status: "info", message: "Paused" });
      this.#setState("paused");
      this.#wake();
    } else {
      this.#log({ status: "info", message: "Pausing after the current iteration" });
    }
    return this.snapshot();
  }

  resume(): RunSnapshot {
    if (!this.#pauseRequested || this.#stopRequested || !this.active) {
      throw new RunConflictError("There is no paused test to resume.");
    }
    this.#pauseRequested = false;
    this.#log({ status: "info", message: "Resumed" });
    this.#setState("running");
    this.#wake?.();
    return this.snapshot();
  }

  /** Cancels the wait and closes the browser, which also aborts a page load. */
  stop(): RunSnapshot {
    if (this.#progress.state !== "running" && this.#progress.state !== "paused") {
      throw new RunConflictError("There is no active test to stop.");
    }
    this.#stopRequested = true;
    this.#log({ status: "info", message: "Stopping" });
    this.#setState("stopping");
    this.#wake?.();
    this.#session?.close().catch(() => {}); // #execute awaits the same close and reports errors
    return this.snapshot();
  }

  /** Returns when it is time for the next iteration, or as soon as a stop is requested. */
  async #waitForNext(delayMs: number): Promise<void> {
    const deadline = Date.now() + delayMs;
    while (!this.#stopRequested) {
      if (this.#pauseRequested) {
        this.#setState("paused");
        await this.#sleep();
        continue;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      await this.#sleep(remaining);
    }
  }

  /** Waits until woken, or until `ms` has passed. */
  #sleep(ms?: number): Promise<void> {
    return new Promise((resolve) => {
      let timer: NodeJS.Timeout | undefined;
      this.#wake = () => {
        clearTimeout(timer);
        this.#wake = null;
        resolve();
      };
      if (ms !== undefined) timer = setTimeout(this.#wake, ms);
    });
  }

  async #execute(config: RunConfig): Promise<void> {
    const stopped: Outcome = { state: "stopped", reason: null };
    let outcome: Outcome;
    try {
      this.#session = await this.openBrowser(config);
      outcome = this.#stopRequested ? stopped : await this.#loop(this.#session, config);
    } catch (error) {
      // Stopping closes the browser, so whatever was in progress fails.
      outcome = this.#stopRequested ? stopped : { state: "failed", reason: errorMessage(error) };
    }

    this.#setState("stopping");
    try {
      await this.#session?.close();
    } catch (error) {
      this.#log({ status: "warning", message: `Browser cleanup failed: ${errorMessage(error)}` });
    }
    this.#session = null;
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
      if (this.#stopRequested) return { state: "stopped", reason: null }; // aborted, so not counted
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
      await this.#waitForNext(nextDelayMs(config));
      if (this.#stopRequested) return { state: "stopped", reason: null };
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
