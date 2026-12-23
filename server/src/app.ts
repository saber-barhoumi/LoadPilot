import { createServer, type Server } from "node:http";
import path from "node:path";
import express, { type RequestHandler } from "express";
import { removeLeftoverProfiles } from "./lib/cleanup.js";
import { errorHandler, HttpError } from "./lib/httpError.js";
import { SessionStore } from "./lib/sessionStore.js";
import { TokenStore } from "./lib/tokenStore.js";
import { runRoutes } from "./routes/runs.js";
import { sessionRoutes } from "./routes/sessions.js";
import { verifyRoutes, type CheckOwnership } from "./routes/verify.js";
import { openGuestBrowser, openSavedBrowser } from "./worker/browser.js";
import { isAllowedHost, isAllowedOrigin, parseTargetUrl, type LocalAccess } from "./worker/guard.js";
import { SessionRecorder } from "./worker/recorder.js";
import { Runner, type OpenBrowser } from "./worker/runner.js";

export interface AppOptions {
  dataDir: string;
  /** Built UI to serve; it may be missing in development. */
  webDir: string;
  access: LocalAccess;
  /** Replaced in tests. */
  openBrowser?: OpenBrowser;
  checkOwnership?: CheckOwnership;
}

export interface App {
  server: Server;
  runner: Runner;
  removeLeftovers(): Promise<string[]>;
  close(): Promise<void>;
}

function localOnly(access: LocalAccess): RequestHandler {
  return (req, _res, next) => {
    const readOnly = req.method === "GET" || req.method === "HEAD";
    if (!isAllowedHost(req.headers.host, access)) {
      throw new HttpError(403, "This Host is not allowed.");
    }
    if (!isAllowedOrigin(req.headers.origin, access, !readOnly)) {
      throw new HttpError(403, "This Origin is not allowed.");
    }
    next();
  };
}

export function createApp(options: AppOptions): App {
  const { access, checkOwnership } = options;
  const tmpDir = path.join(options.dataDir, "tmp");
  const tokens = new TokenStore(path.join(options.dataDir, "tokens.json"));
  const sessions = new SessionStore(path.join(options.dataDir, "sessions"));
  const recorder = new SessionRecorder();
  const runner = new Runner(
    options.openBrowser ??
      (async (config) => {
        const { hostname } = parseTargetUrl(config.targetUrl);
        if (config.sessionMode === "guest") {
          return openGuestBrowser(hostname, config.headless, tmpDir);
        }
        const { storageState } = await sessions.read(config.sessionName!);
        return openSavedBrowser(hostname, config.headless, storageState);
      }),
  );

  const app = express();
  app.disable("x-powered-by");
  app.use(localOnly(access));
  app.use((_req, res, next) => {
    // Other sites must not be able to frame the UI and trick the user into clicking it.
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: "16kb" }));
  app.use("/api/verify", verifyRoutes(tokens, checkOwnership));
  app.use("/api/runs", runRoutes(runner, tokens, sessions, checkOwnership));
  app.use("/api/sessions", sessionRoutes(sessions, recorder, tokens, checkOwnership));
  app.use("/api", () => {
    throw new HttpError(404, "Not found.");
  });
  app.use(express.static(options.webDir));
  app.use(errorHandler);

  const server = createServer(app);
  return {
    server,
    runner,
    removeLeftovers: () => removeLeftoverProfiles(tmpDir),
    close: async () => {
      server.close();
      if (runner.active && runner.snapshot().state !== "stopping") runner.stop();
      await Promise.all([runner.finished, recorder.cancel()]);
      server.closeAllConnections();
    },
  };
}
