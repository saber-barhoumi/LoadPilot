import { RUN_LIMITS } from "@loadpilot/shared";
import {
  isLoopback,
  parseUrl,
  type ConfigDraft,
  type FieldErrors,
  type NumberField,
} from "../lib/configDraft";
import { SessionPanel } from "./SessionPanel";
import { VerifyPanel } from "./VerifyPanel";

const NUMBER_LABELS: Record<NumberField, string> = {
  iterations: "Iterations",
  intervalSec: "Interval (seconds)",
  jitterSec: "Jitter (± seconds)",
  timeoutSec: "Timeout (seconds)",
  slowThresholdMs: "Slow above (ms)",
  maxConsecutiveFailures: "Stop after consecutive failures",
};

interface Props {
  draft: ConfigDraft;
  errors: FieldErrors;
  disabled: boolean;
  onChange: (change: Partial<ConfigDraft>) => void;
}

export function ConfigForm({ draft, errors, disabled, onChange }: Props) {
  const host = parseUrl(draft.targetUrl)?.hostname ?? null;

  const textField = (field: NumberField | "targetUrl", label: string, hint?: string) => {
    const error = errors[field];
    return (
      <div key={field}>
        <label htmlFor={field} className="field-label">
          {label}
        </label>
        <input
          id={field}
          className="input"
          inputMode={field === "targetUrl" ? "url" : "decimal"}
          autoComplete="off"
          value={draft[field]}
          aria-invalid={error !== undefined}
          aria-describedby={error || hint ? `${field}-note` : undefined}
          onChange={(e) => onChange({ [field]: e.target.value })}
        />
        {(error || hint) && (
          <p id={`${field}-note`} className={`mt-1 text-xs ${error ? "text-red-700" : "text-slate-500"}`}>
            {error ?? hint}
          </p>
        )}
      </div>
    );
  };

  return (
    <fieldset disabled={disabled} className="card space-y-5">
      <legend className="sr-only">Test configuration</legend>
      {textField("targetUrl", "Target URL")}
      {host && !isLoopback(host) && <VerifyPanel key={host} host={host} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(Object.keys(NUMBER_LABELS) as NumberField[]).map((field) => {
          const { min, max } = RUN_LIMITS[field];
          return textField(field, NUMBER_LABELS[field], `${min} to ${max}`);
        })}
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="accent-accent-600"
            checked={draft.headless}
            onChange={(e) => onChange({ headless: e.target.checked })}
          />
          Headless (no browser window)
        </label>
        {(["guest", "saved"] as const).map((mode) => (
          <label key={mode} className="flex items-center gap-2">
            <input
              type="radio"
              name="sessionMode"
              className="accent-accent-600"
              checked={draft.sessionMode === mode}
              onChange={() => onChange({ sessionMode: mode })}
            />
            {mode === "guest" ? "Guest session" : "Saved test account"}
          </label>
        ))}
      </div>
      {draft.sessionMode === "saved" && (
        <SessionPanel
          targetUrl={draft.targetUrl}
          host={host}
          selected={draft.sessionName}
          error={errors.sessionName}
          onSelect={(sessionName) => onChange({ sessionName })}
        />
      )}
    </fieldset>
  );
}
