import { describe, expect, it } from "vitest";
import { isAllowedRequest, isLoopbackHost, parseTargetUrl } from "../src/worker/guard.js";

describe("parseTargetUrl", () => {
  it.each(["http://localhost:3000", "https://example.com/a?b=c", "http://[::1]:8080/"])(
    "accepts %s",
    (url) => expect(parseTargetUrl(url)).toBeInstanceOf(URL),
  );

  it.each(["", "localhost", "file:///C:/x", "javascript:alert(1)", "http://user:pw@localhost/"])(
    "rejects %j",
    (url) => expect(() => parseTargetUrl(url)).toThrow(),
  );
});

describe("isLoopbackHost", () => {
  it.each(["http://localhost", "http://LOCALHOST", "http://127.0.0.1:9", "http://[::1]:3000"])(
    "trusts %s",
    (url) => expect(isLoopbackHost(new URL(url).hostname)).toBe(true),
  );

  it.each([
    "http://localhost.evil.com",
    "http://127.0.0.1.nip.io",
    "http://192.168.1.10",
    "http://0.0.0.0",
    "http://example.com",
  ])("does not trust %s", (url) => expect(isLoopbackHost(new URL(url).hostname)).toBe(false));
});

describe("isAllowedRequest", () => {
  it.each([
    "http://example.com/app.js",
    "https://example.com:8443/",
    "wss://example.com/live",
    "data:image/png;base64,AA==",
    "blob:http://example.com/id",
    "about:blank",
  ])("allows %s", (url) => expect(isAllowedRequest(url, "example.com")).toBe(true));

  it.each([
    "https://cdn.example.com/app.js",
    "https://example.com.evil.net/",
    "https://example.com@evil.net/",
    "wss://evil.net/",
    "file:///C:/Windows/win.ini",
    "not a url",
  ])("blocks %s", (url) => expect(isAllowedRequest(url, "example.com")).toBe(false));
});
