import type { RunStats } from "@loadpilot/shared";

export function StatCards({ stats }: { stats: RunStats }) {
  const cards = [
    ["Successful", stats.successes],
    ["Slow", stats.slow],
    ["Failed", stats.failures],
    ["Average load", stats.avgLoadMs === null ? "–" : `${stats.avgLoadMs.toLocaleString()} ms`],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {cards.map(([label, value]) => (
        <div key={label} className="card">
          <dt className="text-sm text-slate-500">{label}</dt>
          <dd className="mt-1 text-2xl font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
