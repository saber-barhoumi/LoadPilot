import type { LogEntry, RunSnapshot } from "@loadpilot/shared";
import { expect, it } from "vitest";
import { EMPTY_RUN, runReducer } from "../src/hooks/runReducer";

const entry = (id: number): LogEntry => ({
  id,
  timestamp: "",
  iteration: id,
  status: "success",
  httpStatus: 200,
  durationMs: 1,
  message: "",
});
const entries = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => entry(from + i));
const run = (runId: string, logs: LogEntry[]): RunSnapshot => ({ ...EMPTY_RUN, runId, logs });
const ids = (snapshot: RunSnapshot) => snapshot.logs.map((log) => log.id);

it("keeps at most 500 log lines", () => {
  const next = runReducer(run("a", entries(1, 500)), { type: "log", ...entry(501) });
  expect(next.logs).toHaveLength(500);
  expect(next.logs[0]!.id).toBe(2);
});

it("merges a snapshot of the same run without duplicates", () => {
  const next = runReducer(run("a", entries(1, 5)), { type: "snapshot", ...run("a", entries(4, 8)) });
  expect(ids(next)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});

it("drops the old log when another run is active", () => {
  const old = run("a", entries(1, 5));
  expect(ids(runReducer(old, { type: "snapshot", ...run("b", entries(1, 2)) }))).toEqual([1, 2]);
  const started = { runId: "b", state: "running", completed: 0, total: 5, reason: null } as const;
  expect(runReducer(old, { type: "state", ...started }).logs).toEqual([]);
});
