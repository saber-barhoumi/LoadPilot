import { useState } from "react";
import { Sidebar, type PageName } from "./components/Sidebar";
import { useRunSocket } from "./hooks/useRunSocket";
import { ComingSoon } from "./pages/ComingSoon";
import { LoadTest } from "./pages/LoadTest";

export function App() {
  const [page, setPage] = useState<PageName>("Load Test");
  const { run, connected } = useRunSocket();

  return (
    <div className="min-h-screen md:flex">
      <Sidebar current={page} connected={connected} onSelect={setPage} />
      <main className="mx-auto w-full min-w-0 max-w-5xl p-6">
        {/* Stays mounted, so the form keeps its values while another page is open. */}
        <div hidden={page !== "Load Test"}>
          <LoadTest run={run} connected={connected} />
        </div>
        {page !== "Load Test" && <ComingSoon title={page} />}
      </main>
    </div>
  );
}
