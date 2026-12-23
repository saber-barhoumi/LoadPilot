import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { ServerEvent } from "@loadpilot/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createApp, type App } from "../src/app.js";
import type { CheckOwnership } from "../src/routes/verify.js";
import type { BrowserSession } from "../src/worker/browser.js";
import { localAccess, type LocalAccess } from "../src/worker/guard.js";

let app: App;
let port: number;
let dataDir: string;
const checkOwnership = vi.fn<CheckOwnership>();
const openBrowser = vi.fn(
  async (): Promise<BrowserSession> => ({
    visit: async () => ({ httpStatus: 200, durationMs: 10, error: null, blockedRequests: 0 }),
    reset: async () => {},
    close: async () => {},
  }),
);

beforeEach(async () => {
  vi.clearAllMocks();
  checkOwnership.mockResolvedValue({ verified: false, message: "not verified" });
  dataDir = await mkdtemp(path.join(os.tmpdir(), "loadpilot-test-"));
  const access: { -readonly [K in keyof LocalAccess]: LocalAccess[K] } = localAccess(0);
  app = createApp({ dataDir, webDir: dataDir, access, openBrowser, checkOwnership });
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  port = (app.server.address() as AddressInfo).port;
  Object.assign(access, localAccess(port));
});
afterEach(async () => {
  await app.close();
  await rm(dataDir, { recursive: true, force: true });
});

interface Reply {
  status: number;
  body: any;
}

/** Uses node:http because fetch does not allow setting Host. */
function call(method: string, url: string, body?: unknown, headers = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: url,
        headers: {
          "content-type": "application/json",
          origin: `http://localhost:${port}`,
          ...headers,
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode!, body: text && JSON.parse(text) }));
      },
    );
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const local = { targetUrl: "http://localhost:3000" };
const external = { targetUrl: "https://example.com/" };

describe("access", () => {
  it("rejects foreign Host and Origin headers", async () => {
    const get = (headers: object) => call("GET", "/api/runs/current", undefined, headers);
    expect((await get({})).status).toBe(200);
    expect((await get({ host: `evil.net:${port}` })).status).toBe(403);
    expect((await get({ origin: "https://evil.net" })).status).toBe(403);
    expect((await call("POST", "/api/runs", local, { origin: "https://evil.net" })).status).toBe(403);
    expect(openBrowser).not.toHaveBeenCalled();
  });

  it("rejects WebSockets from other origins", async () => {
    const connect = (origin?: string) =>
      new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
        ws.on("open", () => (ws.close(), resolve("open")));
        ws.on("error", () => resolve("rejected"));
      });
    expect(await connect(`http://localhost:${port}`)).toBe("open");
    expect(await connect("https://evil.net")).toBe("rejected");
    expect(await connect(undefined)).toBe("rejected");
  });
});

describe("runs", () => {
  it("starts with defaults, allows one at a time, and stops", async () => {
    const started = await call("POST", "/api/runs", local);
    expect(started).toMatchObject({ status: 201, body: { state: "running", total: 100 } });
    expect((await call("POST", "/api/runs", local)).status).toBe(409);
    expect((await call("POST", "/api/runs/current/stop")).status).toBe(200);
    await app.runner.finished;
    expect((await call("GET", "/api/runs/current")).body.state).toBe("stopped");
    expect((await call("POST", "/api/runs/current/pause")).status).toBe(409);
  });

  it.each([
    ["targetUrl", "file:///C:/x"],
    ["iterations", 1001],
    ["iterations", 1.5],
    ["intervalSec", 1],
    ["jitterSec", 6],
    ["timeoutSec", 121],
    ["slowThresholdMs", 99],
    ["maxConsecutiveFailures", 0],
    ["headless", "yes"],
    ["sessionMode", "other"],
  ])("rejects %s = %j", async (field, value) => {
    const reply = await call("POST", "/api/runs", { ...local, [field]: value });
    expect(reply.status).toBe(400);
    expect(Object.keys(reply.body.fields)).toEqual([field]);
  });

  it("rejects unverified external hosts and re-checks verified ones before every run", async () => {
    expect((await call("POST", "/api/runs", external)).status).toBe(403);
    expect(checkOwnership).not.toHaveBeenCalled(); // no token was issued yet

    const { body } = await call("POST", "/api/verify/token", { host: "example.com" });
    expect((await call("POST", "/api/runs", external)).status).toBe(403);
    expect(checkOwnership).toHaveBeenLastCalledWith("example.com", body.token);

    checkOwnership.mockResolvedValue({ verified: true, message: "ok" });
    expect((await call("POST", "/api/runs", external)).status).toBe(201);
    app.runner.stop();
    await app.runner.finished;

    checkOwnership.mockResolvedValue({ verified: false, message: "gone" });
    expect((await call("POST", "/api/runs", external)).status).toBe(403);
    expect(openBrowser).toHaveBeenCalledTimes(1);
  });
});

describe("verify", () => {
  it("keeps one token per host", async () => {
    const token = async (host: string) =>
      (await call("POST", "/api/verify/token", { host })).body.token;
    const first = await token("example.com");
    expect(await token("EXAMPLE.com")).toBe(first);
    expect(await token("other.com")).not.toBe(first);
    expect((await call("POST", "/api/verify/token", { host: "a.com/x" })).status).toBe(400);
  });
});

describe("sessions", () => {
  beforeEach(async () => {
    await mkdir(path.join(dataDir, "sessions"));
    await writeFile(
      path.join(dataDir, "sessions", "test-user.json"),
      JSON.stringify({ host: "localhost", createdAt: "x", storageState: { cookies: [], origins: [] } }),
    );
  });

  it("lists sessions without their contents", async () => {
    expect((await call("GET", "/api/sessions")).body).toEqual({
      sessions: [{ name: "test-user", host: "localhost", createdAt: "x" }],
      recording: null,
    });
  });

  it("uses a session only on the host it was recorded for", async () => {
    const saved = { sessionMode: "saved", sessionName: "test-user" };
    const otherHost = await call("POST", "/api/runs", { targetUrl: "http://127.0.0.1:3000", ...saved });
    expect(otherHost.status).toBe(400);
    expect(otherHost.body.fields.sessionName).toContain("localhost");
    expect((await call("POST", "/api/runs", { ...local, ...saved })).status).toBe(201);
  });

  it("rejects unsafe, missing and duplicate names", async () => {
    const run = (sessionName?: string) =>
      call("POST", "/api/runs", { ...local, sessionMode: "saved", sessionName });
    expect((await run()).status).toBe(400);
    expect((await run("../tokens")).status).toBe(400);
    expect((await run("missing")).status).toBe(404);
    expect((await call("DELETE", "/api/sessions/..%2Ftokens")).status).toBe(400);
    const record = (name: string) =>
      call("POST", "/api/sessions", { name, url: "http://localhost:3000" });
    expect((await record("a b")).status).toBe(400);
    expect((await record("NUL")).status).toBe(400);
    expect((await record("Test-User")).status).toBe(409);
  });

  it("deletes a session", async () => {
    expect((await call("DELETE", "/api/sessions/test-user")).body.sessions).toEqual([]);
    expect((await call("DELETE", "/api/sessions/test-user")).status).toBe(404);
  });
});

it("sends a snapshot on connect, then live events", async () => {
  const events: ServerEvent[] = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://localhost:${port}` });
  ws.on("message", (data) => events.push(JSON.parse(String(data))));
  await vi.waitFor(() => expect(events).toMatchObject([{ type: "snapshot", state: "idle" }]));
  await call("POST", "/api/runs", { ...local, iterations: 1 });
  await vi.waitFor(() =>
    expect(events.at(-1)).toMatchObject({ type: "state", state: "completed", completed: 1 }),
  );
  expect(events.map((event) => event.type)).toEqual(expect.arrayContaining(["log", "stats"]));
  ws.close();
});
