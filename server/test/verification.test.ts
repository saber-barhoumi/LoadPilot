import { describe, expect, it, vi } from "vitest";
import { checkOwnership, generateToken, parseHostname } from "../src/worker/guard.js";

const token = generateToken();
const respond = (body: string | null, init?: ResponseInit) =>
  vi.fn<typeof fetch>(async () => new Response(body, init));

describe("generateToken", () => {
  it("is long and different each time", () => {
    expect(token).toMatch(/^loadpilot-[0-9a-f]{64}$/);
    expect(generateToken()).not.toBe(token);
  });
});

describe("parseHostname", () => {
  it("normalises case", () => expect(parseHostname("Example.COM")).toBe("example.com"));

  it.each(["", "https://example.com", "example.com/path", "example.com:8443", "a@example.com", "a b"])(
    "rejects %j",
    (input) => expect(() => parseHostname(input)).toThrow(),
  );
});

describe("checkOwnership", () => {
  it("accepts the exact token over https without following redirects", async () => {
    const fetchImpl = respond(token);
    expect((await checkOwnership("example.com", token, fetchImpl)).verified).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://example.com/.well-known/loadpilot-verify.txt");
    expect(init?.redirect).toBe("manual");
  });

  it.each([
    ["a different token", respond(generateToken())],
    ["surrounding text", respond(`${token} and more`)],
    ["a trailing line break", respond(`${token}\n`)],
    ["an empty body", respond("")],
    ["a redirect", respond(null, { status: 302, headers: { location: "https://evil.net" } })],
    ["the token with an error status", respond(token, { status: 404 })],
  ])("rejects %s", async (_name, fetchImpl) => {
    expect((await checkOwnership("example.com", token, fetchImpl)).verified).toBe(false);
  });

  it("reports an unreachable host instead of throwing", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND") });
    });
    const result = await checkOwnership("example.com", token, fetchImpl);
    expect(result.verified).toBe(false);
    expect(result.message).toContain("ENOTFOUND");
  });
});
