import type { LogEntry, LogStatus } from "@loadpilot/shared";
import { useLayoutEffect, useRef } from "react";

const STATUS_COLORS: Record<LogStatus, string> = {
  success: "text-green-700",
  slow: "text-amber-700",
  timeout: "text-red-700",
  http_error: "text-red-700",
  network_error: "text-red-700",
  info: "text-slate-500",
  warning: "text-amber-700",
  error: "text-red-700",
};

export function LogConsole({ logs }: { logs: LogEntry[] }) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  // Follow new lines unless the user has scrolled up to read older ones.
  useLayoutEffect(() => {
    if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [logs]);

  return (
    <section className="card" aria-label="Live log">
      <h2 className="mb-3 text-sm font-medium text-slate-700">Live log</h2>
      <div
        ref={box}
        tabIndex={0}
        onScroll={({ currentTarget: el }) => {
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className="h-72 overflow-auto rounded-md bg-slate-50 p-3 font-mono text-xs leading-5"
      >
        {logs.length === 0 && <p className="text-slate-500">Start a test to see its log here.</p>}
        {logs.map((entry) => (
          <div key={entry.id} className="flex gap-3">
            <time className="shrink-0 text-slate-500" dateTime={entry.timestamp}>
              {new Date(entry.timestamp).toLocaleTimeString()}
            </time>
            <span className="w-10 shrink-0 text-right text-slate-500">
              {entry.iteration !== null && `#${entry.iteration}`}
            </span>
            <span className={`w-24 shrink-0 ${STATUS_COLORS[entry.status]}`}>{entry.status}</span>
            <span className="w-8 shrink-0">{entry.httpStatus}</span>
            <span className="w-16 shrink-0 text-right">
              {entry.durationMs !== null && `${entry.durationMs} ms`}
            </span>
            <span className="min-w-48 break-words">{entry.message}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
