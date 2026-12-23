import type { RunProgress, RunState } from "@loadpilot/shared";

const STATE_LABELS: Record<RunState, string> = {
  idle: "Ready",
  running: "Running",
  paused: "Paused",
  stopping: "Stopping",
  completed: "Completed",
  stopped: "Stopped",
  failed: "Failed",
};

export function ProgressBar({ state, completed, total, reason }: Omit<RunProgress, "runId">) {
  const percent = total === 0 ? 0 : (completed / total) * 100;
  return (
    <div className="card">
      <div className="mb-2 flex justify-between gap-4 text-sm">
        <span role="status" className={state === "failed" ? "text-red-700" : "text-slate-700"}>
          <span className="font-medium">{STATE_LABELS[state]}</span>
          {reason && `: ${reason}`}
        </span>
        <span className="shrink-0 tabular-nums">
          {completed} / {total}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Completed iterations"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={completed}
        className="h-2 overflow-hidden rounded-full bg-slate-200"
      >
        <div className="h-full rounded-full bg-accent-600" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
