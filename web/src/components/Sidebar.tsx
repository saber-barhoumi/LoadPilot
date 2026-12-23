export const PAGES = ["Load Test", "API Test", "Scheduled Runs", "Reports"] as const;
export type PageName = (typeof PAGES)[number];

interface Props {
  current: PageName;
  connected: boolean;
  onSelect: (page: PageName) => void;
}

export function Sidebar({ current, connected, onSelect }: Props) {
  return (
    <aside className="flex shrink-0 flex-col border-b border-slate-200 bg-white p-4 md:min-h-screen md:w-56 md:border-b-0 md:border-r">
      <p className="mb-4 px-3 text-lg font-semibold">LoadPilot</p>
      <nav aria-label="Main" className="flex flex-wrap gap-1 md:flex-col">
        {PAGES.map((page) => (
          <button
            key={page}
            type="button"
            aria-current={page === current ? "page" : undefined}
            onClick={() => onSelect(page)}
            className={`rounded-md px-3 py-2 text-left text-sm font-medium ${
              page === current ? "bg-accent-50 text-accent-700" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {page}
          </button>
        ))}
      </nav>
      <p role="status" className="mt-4 px-3 text-xs text-slate-500 md:mt-auto">
        {connected ? "Connected to server" : "Server not connected, retrying…"}
      </p>
    </aside>
  );
}
