import { SESSION_NAME_PATTERN, type SessionsResponse } from "@loadpilot/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";

interface Props {
  targetUrl: string;
  host: string | null;
  selected: string;
  error?: string;
  onSelect: (name: string) => void;
}

export function SessionPanel({ targetUrl, host, selected, error, onSelect }: Props) {
  const [data, setData] = useState<SessionsResponse>({ sessions: [], recording: null });
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { recording } = data;

  const refresh = useCallback(
    () => api.listSessions().then(setData, (e: Error) => setProblem(e.message)),
    [],
  );
  useEffect(() => void refresh(), [refresh]);
  // Closing the browser window by hand also ends a recording.
  const isRecording = recording !== null;
  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [isRecording, refresh]);

  /** Returns whether the action succeeded. */
  const attempt = async (action: () => Promise<SessionsResponse>): Promise<boolean> => {
    setBusy(true);
    setProblem(null);
    try {
      setData(await action());
      return true;
    } catch (e) {
      await refresh();
      setProblem((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const record = () => {
    if (!SESSION_NAME_PATTERN.test(name)) {
      setProblem("Use 1 to 40 letters, digits, - or _ for the session name.");
      return;
    }
    void attempt(() => api.recordSession(name, targetUrl));
  };
  const save = async () => {
    const saved = recording?.name;
    if (saved && (await attempt(() => api.finishRecording("save")))) {
      onSelect(saved);
      setName("");
    }
  };
  const remove = async () => {
    if (!confirm(`Delete the saved session "${selected}"?`)) return;
    if (await attempt(() => api.deleteSession(selected))) onSelect("");
  };

  return (
    <div className="space-y-4 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm">
      <div>
        <label htmlFor="sessionName" className="field-label">
          Saved session
        </label>
        <div className="flex gap-2">
          <select
            id="sessionName"
            className="input"
            value={selected}
            aria-invalid={error !== undefined}
            aria-describedby={error ? "sessionName-error" : undefined}
            onChange={(e) => onSelect(e.target.value)}
          >
            <option value="">Choose a session</option>
            {data.sessions.map((session) => (
              <option key={session.name} value={session.name} disabled={session.host !== host}>
                {session.name} ({session.host})
              </option>
            ))}
          </select>
          <button type="button" className="button" disabled={busy || !selected} onClick={remove}>
            Delete
          </button>
        </div>
        {error && (
          <p id="sessionName-error" className="mt-1 text-red-700">
            {error}
          </p>
        )}
      </div>

      {recording ? (
        <div>
          <p>
            Recording <strong>{recording.name}</strong>. Sign in to {recording.host} in the browser window
            that opened, then click Save.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="button button-primary" disabled={busy} onClick={save}>
              Save
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => attempt(() => api.finishRecording("cancel"))}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div>
          <label htmlFor="newSession" className="field-label">
            New session name
          </label>
          <div className="flex gap-2">
            <input
              id="newSession"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="test-account"
            />
            <button type="button" className="button shrink-0" disabled={busy || !host} onClick={record}>
              Record session
            </button>
          </div>
        </div>
      )}

      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}
      <p className="text-slate-600">
        A session file gives access to the signed-in account to anyone who has it. Use a test account, and
        delete the session when you are done. Passwords are never stored.
      </p>
    </div>
  );
}
