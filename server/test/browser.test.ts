import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openGuestBrowser, openSavedBrowser, type BrowserSession } from "../src/worker/browser.js";

/** `localhost` is the tested host; `127.0.0.1` reaches the same server as "another host". */
let server: Server;
let port: number;
let requests: { host: string; url: string; cookie: string | undefined }[] = [];

const page = (body: string) => (_: IncomingMessage, res: ServerResponse) =>
  res.setHeader("content-type", "text/html").end(`<!doctype html><title>t</title>${body}`);
const redirect = (location: () => string) => (_: IncomingMessage, res: ServerResponse) =>
  res.writeHead(302, { location: location() }).end();
const other = (pathname: string) => `http://127.0.0.1:${port}${pathname}`;

const routes: Record<string, (req: IncomingMessage, res: ServerResponse) => void> = {
  "/ok": page("ok"),
  "/same-redirect": redirect(() => "/ok"),
  "/other-redirect": redirect(() => other("/leak")),
  "/double-redirect": redirect(() => "/other-redirect"),
  "/script-navigation": (req, res) => page(`<script>location.href="${other("/leak")}"</script>`)(req, res),
  "/third-party": (req, res) =>
    page(`<img src="${other("/leak")}"><img src="/other-redirect"><iframe src="${other("/leak")}"></iframe>
      <script>new WebSocket("ws://127.0.0.1:${port}/leak"); window.open("${other("/leak")}")</script>`)(req, res),
  "/storage": page(`<script>
    const seen = [document.cookie, localStorage.x, sessionStorage.x].join("");
    document.cookie = "x=1; max-age=999"; localStorage.x = 1; sessionStorage.x = 1;
    document.write('<img src="/seen?' + encodeURIComponent(seen) + '">');
  </script>`),
  "/429": (_, res) => void res.writeHead(429).end("slow down"),
  "/hang": () => {},
};

let root: string;
let session: BrowserSession | undefined;

beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push({ host: req.headers.host!, url: req.url!, cookie: req.headers.cookie });
    const route = routes[req.url!];
    if (route) route(req, res);
    else res.writeHead(204).end();
  });
  server.on("upgrade", (req, socket) => {
    requests.push({ host: req.headers.host!, url: req.url!, cookie: undefined });
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(async () => {
  requests = [];
  root = await mkdtemp(path.join(os.tmpdir(), "loadpilot-test-"));
});
afterEach(async () => {
  await session?.close();
  session = undefined;
  await rm(root, { recursive: true, force: true });
});

const url = (pathname: string) => `http://localhost:${port}${pathname}`;
const leaks = () => requests.filter((r) => r.host.startsWith("127.0.0.1"));
const openGuest = async () => (session = await openGuestBrowser("localhost", true, root));

// Needs `npx playwright install chromium`.
describe.skipIf(!existsSync(chromium.executablePath()))("browser", { timeout: 30_000 }, () => {
  it("loads pages and follows redirects on the same host", async () => {
    await openGuest();
    for (const pathname of ["/ok", "/same-redirect"]) {
      const result = await session!.visit(url(pathname), 10_000);
      expect(result).toMatchObject({ httpStatus: 200, error: null, blockedRequests: 0 });
      expect(result.durationMs).toBeGreaterThan(0);
    }
  });

  it.each(["/other-redirect", "/double-redirect"])("blocks %s to another host", async (pathname) => {
    await openGuest();
    const result = await session!.visit(url(pathname), 10_000);
    expect(result.error).toEqual({
      kind: "network",
      message: `Blocked navigation to 127.0.0.1:${port}`,
    });
    expect(leaks()).toEqual([]);
  });

  it("blocks script navigation, subresources, sockets and popups to another host", async () => {
    await openGuest();
    await session!.visit(url("/script-navigation"), 10_000);
    const result = await session!.visit(url("/third-party"), 10_000);
    expect(result.error).toBeNull();
    expect(result.blockedRequests).toBeGreaterThanOrEqual(3);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(leaks()).toEqual([]);
  });

  it("clears cookies and storage between guest iterations", async () => {
    await openGuest();
    for (let i = 0; i < 2; i++) {
      await session!.visit(url("/storage"), 10_000);
      await session!.reset();
    }
    expect(requests.filter((r) => r.url.startsWith("/seen")).map((r) => r.url)).toEqual([
      "/seen?",
      "/seen?",
    ]);
  });

  it("reports the HTTP status and timeouts", async () => {
    await openGuest();
    expect(await session!.visit(url("/429"), 10_000)).toMatchObject({ httpStatus: 429 });
    expect((await session!.visit(url("/hang"), 1000)).error?.kind).toBe("timeout");
  });

  it("deletes the profile on close, also when a load is in progress", async () => {
    await openGuest();
    expect(await readdir(root)).toHaveLength(1);
    const visit = session!.visit(url("/hang"), 10_000).catch(() => "aborted");
    await session!.close();
    await visit;
    expect(await readdir(root)).toEqual([]);
  });

  it("keeps a saved session signed in across iterations", async () => {
    const cookie = {
      name: "auth",
      value: "yes",
      domain: "localhost",
      path: "/",
      expires: -1,
      httpOnly: true,
      secure: false,
      sameSite: "Lax" as const,
    };
    session = await openSavedBrowser("localhost", true, { cookies: [cookie], origins: [] });
    await session.visit(url("/ok"), 10_000);
    await session.reset();
    await session.visit(url("/ok"), 10_000);
    const cookies = requests.filter((r) => r.url === "/ok").map((r) => r.cookie);
    expect(cookies).toEqual(["auth=yes", "auth=yes"]);
  });
});
