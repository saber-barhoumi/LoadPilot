import { DEFAULT_RUN_CONFIG, type RunSnapshot } from "@loadpilot/shared";
import { useEffect, useRef, useState } from "react";
import { ConfigForm } from "../components/ConfigForm";
import { Controls, isActive, type ControlAction } from "../components/Controls";
import { LogConsole } from "../components/LogConsole";
import { ProgressBar } from "../components/ProgressBar";
import { StatCards } from "../components/StatCards";
import { api, ApiError } from "../lib/api";
import { parseDraft, toDraft, type ConfigDraft, type FieldErrors } from "../lib/configDraft";

interface Props {
  run: RunSnapshot;
  connected: boolean;
}

export function LoadTest({ run, connected }: Props) {
  const [draft, setDraft] = useState<ConfigDraft>(() => toDraft(DEFAULT_RUN_CONFIG));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // After a page reload, show the configuration of the run the server knows about.
  // Later reconnects must not overwrite what the user has typed since.
  const restored = useRef(false);
  useEffect(() => {
    if (!connected || restored.current) return;
    restored.current = true;
    if (run.config) setDraft(toDraft(run.config));
  }, [connected, run.config]);

  const change = (values: Partial<ConfigDraft>) => {
    setDraft((current) => ({ ...current, ...values }));
    setErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(values)) delete next[field];
      return next;
    });
  };

  const act = async (action: ControlAction) => {
    setProblem(null);
    const { config, errors: invalid } = parseDraft(draft);
    if (action === "start") {
      setErrors(invalid);
      if (Object.keys(invalid).length > 0) {
        setProblem("Correct the marked fields first.");
        return;
      }
    }
    setBusy(true);
    try {
      if (action === "start") await api.startRun(config);
      else await api.controlRun(action);
    } catch (error) {
      setProblem((error as Error).message);
      if (error instanceof ApiError) setErrors(error.fields);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Load Test</h1>
      <ConfigForm draft={draft} errors={errors} disabled={isActive(run.state)} onChange={change} />
      <div>
        <Controls state={run.state} disabled={busy || !connected} onAction={act} />
        {problem && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {problem}
          </p>
        )}
      </div>
      <ProgressBar
        state={run.state}
        completed={run.completed}
        total={run.total}
        reason={run.reason}
      />
      <StatCards stats={run.stats} />
      <LogConsole logs={run.logs} />
    </div>
  );
}
