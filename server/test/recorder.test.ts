import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SessionRecorder } from "../src/worker/recorder.js";

let server: Server;
let url: URL;

beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader("set-cookie", "auth=yes; HttpOnly");
    res.setHeader("content-type", "text/html");
    res.end("<script>localStorage.user = 'me'</script>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = new URL(`http://localhost:${(server.address() as AddressInfo).port}/`);
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

// Needs `npx playwright install chromium`.
describe.skipIf(!existsSync(chromium.executablePath()))("SessionRecorder", { timeout: 30_000 }, () => {
  it("records cookies and storage, one session at a time", async () => {
    const recorder = new SessionRecorder(true);
    await recorder.start("me", url);
    expect(recorder.current).toEqual({ name: "me", host: "localhost" });
    await expect(recorder.start("again", url)).rejects.toThrow("already being recorded");

    const store = vi.fn(async () => {});
    await recorder.save(store);
    expect(store).toHaveBeenCalledWith(
      "me",
      "localhost",
      expect.objectContaining({
        cookies: [expect.objectContaining({ name: "auth", value: "yes" })],
      }),
    );
    expect(recorder.current).toBeNull();
    await expect(recorder.save(store)).rejects.toThrow("No session is being recorded");
  });

  it("can be cancelled and started again", async () => {
    const recorder = new SessionRecorder(true);
    await recorder.start("one", url);
    await recorder.cancel();
    expect(recorder.current).toBeNull();
    await recorder.start("two", url);
    expect(recorder.current?.name).toBe("two");
    await recorder.cancel();
  });
});
