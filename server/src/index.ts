import path from "node:path";
import { createApp } from "./app.js";
import { localAccess } from "./worker/guard.js";

const HOST = "127.0.0.1";
const PORT = 4000;
const VITE_PORT = 5173;

const dev = process.argv.includes("--dev");
// src/ and dist/ are both one level below the server package.
const root = path.resolve(import.meta.dirname, "../..");

const app = createApp({
  dataDir: path.join(root, "data"),
  webDir: path.join(root, "web", "dist"),
  access: localAccess(PORT, dev ? [PORT, VITE_PORT] : [PORT]),
});

app.server.on("error", (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `Port ${PORT} is already in use. Is LoadPilot already running?`
      : error,
  );
  process.exit(1);
});

// Listening first proves that no other LoadPilot is using the profiles deleted here.
app.server.listen(PORT, HOST, () => {
  console.log(`LoadPilot server: http://localhost:${PORT}`);
  if (dev) console.log(`Open the UI at http://localhost:${VITE_PORT}`);
  app.removeLeftovers().then(
    (failed) => {
      for (const dir of failed) console.warn(`Could not delete leftover profile ${dir}`);
    },
    (error) => console.warn("Could not clean up leftover profiles:", error),
  );
});

let closing = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    app.close().finally(() => process.exit(0));
  });
}
