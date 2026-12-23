import { UI_LOG_LIMIT, type RunSnapshot, type ServerEvent } from "@loadpilot/shared";

export const EMPTY_RUN: RunSnapshot = {
  runId: null,
  state: "idle",
  completed: 0,
  total: 0,
  reason: null,
  config: null,
  stats: { successes: 0, slow: 0, failures: 0, avgLoadMs: null },
  logs: [],
};

export function runReducer(run: RunSnapshot, event: ServerEvent): RunSnapshot {
  switch (event.type) {
    case "snapshot": {
      const { type: _, ...snapshot } = event;
      if (snapshot.runId !== run.runId) return snapshot;
      // Same run after a reconnect: keep the older lines the snapshot no longer has.
      const firstId = snapshot.logs[0]?.id ?? Infinity;
      const older = run.logs.filter((entry) => entry.id < firstId);
      return { ...snapshot, logs: [...older, ...snapshot.logs].slice(-UI_LOG_LIMIT) };
    }
    case "state": {
      const { type: _, ...progress } = event;
      const newRun = progress.runId !== run.runId;
      return { ...run, ...progress, logs: newRun ? [] : run.logs };
    }
    case "stats": {
      const { type: _, ...stats } = event;
      return { ...run, stats };
    }
    case "log": {
      const { type: _, ...entry } = event;
      return { ...run, logs: [...run.logs, entry].slice(-UI_LOG_LIMIT) };
    }
  }
}
