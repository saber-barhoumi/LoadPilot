import type { RunState } from "@loadpilot/shared";

export type ControlAction = "start" | "pause" | "resume" | "stop";

interface Props {
  state: RunState;
  /** True while a request is in progress or the server is unreachable. */
  disabled: boolean;
  onAction: (action: ControlAction) => void;
}

export function isActive(state: RunState): boolean {
  return state === "running" || state === "paused" || state === "stopping";
}

export function Controls({ state, disabled, onAction }: Props) {
  const buttons: [ControlAction, string, boolean][] = [
    ["start", "Start", !isActive(state)],
    ["pause", "Pause", state === "running"],
    ["resume", "Resume", state === "paused"],
    ["stop", "Stop", state === "running" || state === "paused"],
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {buttons.map(([action, label, available]) => (
        <button
          key={action}
          type="button"
          className={`button ${action === "start" ? "button-primary" : ""}`}
          disabled={disabled || !available}
          onClick={() => onAction(action)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
