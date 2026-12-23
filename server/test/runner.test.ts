import { DEFAULT_RUN_CONFIG, type RunConfig, type RunState } from "@loadpilot/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserSession, VisitResult } from "../src/worker/browser.js";
import { classify, nextDelayMs, RunConflictError, Runner } from "../src/worker/runner.js";

const ok: VisitResult = { httpStatus: 200, durationMs: 50, error: null, blockedRequests: 0 };
const http = (httpStatus: number): VisitResult => ({ ...ok, httpStatus });
const slow: VisitResult = { ...ok, durationMs: 5000 };
const timeout: VisitResult = { ...ok, httpStatus: null, error: { kind: "timeout", message: "t" } };
const network: VisitResult = { ...ok, httpStatus: null, error: { kind: "network", message: "n" } };

const config = (change: Partial<RunConfig> = {}): RunConfig => ({
  ...DEFAULT_RUN_CONFIG,
  iterations: 3,
  intervalSec: 10,
  jitterSec: 0,
  ...change,
});

/** Visits return `results` in order, then repeat the last one. */
function setup(...results: VisitResult[]) {
  const session = {
    visit: vi.fn(async () => (results.length > 1 ? results.shift()! : results[0]!)),
    reset: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  } satisfies BrowserSession;
  const runner = new Runner(async () => session);
  const states: RunState[] = [];
  runner.on("event", (event) => {
    if (event.type === "state" && states.at(-1) !== event.state) states.push(event.state);
  });
  return { runner, session, states };
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("classify", () => {
  it.each([
    [ok, "success"],
    [{ ...ok, durationMs: 3000 }, "success"],
    [{ ...ok, durationMs: 3001 }, "slow"],
    [http(400), "http_error"],
    [http(503), "http_error"],
    [timeout, "timeout"],
    [network, "network_error"],
    [{ ...timeout, httpStatus: 429 }, "http_error"],
  ] as const)("%j is %s", (result, status) => expect(classify(result, 3000)).toBe(status));
});

describe("nextDelayMs", () => {
  it("applies jitter in both directions", () => {
    expect(nextDelayMs({ intervalSec: 10, jitterSec: 2 }, () => 0)).toBe(8000);
    expect(nextDelayMs({ intervalSec: 10, jitterSec: 2 }, () => 1)).toBe(12_000);
  });
  it("never goes below 2 seconds", () =>
    expect(nextDelayMs({ intervalSec: 2, jitterSec: 5 }, () => 0)).toBe(2000));
});

describe("Runner", () => {
  it("completes with correct counts and cleans the page between iterations", async () => {
    const { runner, session, states } = setup(ok, slow, http(500));
    runner.start(config());
    await advance(20_000);
    expect(runner.snapshot()).toMatchObject({
      state: "completed",
      completed: 3,
      total: 3,
      stats: { successes: 1, slow: 1, failures: 1, avgLoadMs: 2525 },
    });
    expect(states).toEqual(["running", "stopping", "completed"]);
    expect(session.reset).toHaveBeenCalledTimes(2);
    expect(session.close).toHaveBeenCalled();
  });

  it("waits the interval between iterations", async () => {
    const { runner, session } = setup(ok);
    runner.start(config());
    await advance(9_999);
    expect(session.visit).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(session.visit).toHaveBeenCalledTimes(2);
  });

  it("fails after the allowed number of consecutive failures", async () => {
    const { runner } = setup(timeout, http(500), network);
    runner.start(config({ iterations: 100, maxConsecutiveFailures: 5 }));
    await advance(1_000_000);
    expect(runner.snapshot()).toMatchObject({ state: "failed", completed: 5 });
  });

  it("resets the failure count after a success or a slow load", async () => {
    const { runner } = setup(network, ok, network, slow, network, ok);
    runner.start(config({ iterations: 6, maxConsecutiveFailures: 2 }));
    await advance(1_000_000);
    expect(runner.snapshot()).toMatchObject({ state: "completed", stats: { failures: 3 } });
  });

  it.each([403, 429])("stops at once on HTTP %i", async (status) => {
    const { runner } = setup(http(status));
    runner.start(config());
    await advance(0);
    expect(runner.snapshot()).toMatchObject({ state: "failed", completed: 1 });
    expect(runner.snapshot().reason).toContain(String(status));
  });

  it("pauses during the wait, and resumes without shortening the interval", async () => {
    const { runner, session } = setup(ok);
    runner.start(config());
    await advance(1000);
    expect(runner.pause().state).toBe("paused");
    await advance(1000);
    expect(runner.resume().state).toBe("running");
    await advance(7_999);
    expect(session.visit).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(session.visit).toHaveBeenCalledTimes(2);
    runner.pause();
    await advance(1_000_000);
    expect(session.visit).toHaveBeenCalledTimes(2);
  });

  it("finishes the current iteration before pausing", async () => {
    const { runner, session } = setup(ok);
    let finish!: (result: VisitResult) => void;
    session.visit.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    runner.start(config());
    await advance(0);
    expect(runner.pause().state).toBe("running");
    finish(ok);
    await advance(0);
    expect(runner.snapshot()).toMatchObject({ state: "paused", completed: 1 });
  });

  it.each(["running", "paused"])("stops during the wait while %s", async (state) => {
    const { runner, session, states } = setup(ok);
    runner.start(config());
    await advance(1000);
    if (state === "paused") runner.pause();
    expect(runner.stop().state).toBe("stopping");
    await advance(0);
    expect(runner.snapshot()).toMatchObject({ state: "stopped", completed: 1 });
    expect(states.slice(-2)).toEqual(["stopping", "stopped"]);
    expect(session.close).toHaveBeenCalled();
  });

  it("aborts a page load on stop without counting it", async () => {
    const { runner, session } = setup(ok);
    let abort!: (error: Error) => void;
    session.visit.mockImplementationOnce(() => new Promise((_, reject) => (abort = reject)));
    session.close.mockImplementation(async () => abort(new Error("closed")));
    runner.start(config());
    await advance(0);
    runner.stop();
    await advance(0);
    expect(runner.snapshot()).toMatchObject({ state: "stopped", completed: 0 });
  });

  it("closes a browser that finishes opening after a stop", async () => {
    const { session } = setup(ok);
    let opened!: (session: BrowserSession) => void;
    const runner = new Runner(() => new Promise((resolve) => (opened = resolve)));
    runner.start(config());
    runner.stop();
    opened(session);
    await advance(0);
    expect(runner.snapshot().state).toBe("stopped");
    expect(session.visit).not.toHaveBeenCalled();
    expect(session.close).toHaveBeenCalled();
  });

  it("fails when the browser cannot open, and can start again", async () => {
    const runner = new Runner(async () => {
      throw new Error("no browser");
    });
    runner.start(config());
    await advance(0);
    expect(runner.snapshot()).toMatchObject({ state: "failed", reason: "no browser" });
    expect(() => runner.start(config())).not.toThrow();
  });

  it("allows one run at a time and rejects controls that do not apply", async () => {
    const { runner } = setup(ok);
    for (const action of ["pause", "resume", "stop"] as const) {
      expect(() => runner[action]()).toThrow(RunConflictError);
    }
    runner.start(config());
    expect(() => runner.start(config())).toThrow(RunConflictError);
    expect(() => runner.resume()).toThrow(RunConflictError);
  });

  it("keeps the last 200 log entries", async () => {
    const { runner } = setup(ok);
    runner.start(config({ iterations: 300 }));
    await advance(10_000_000);
    const { logs } = runner.snapshot();
    expect(logs).toHaveLength(200);
    expect(logs.at(-1)!.id - logs[0]!.id).toBe(199);
  });
});
