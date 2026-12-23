import { describe, expect, it } from "vitest";
import { isAllowedHost, isAllowedOrigin, localAccess } from "../src/worker/guard.js";

const access = localAccess(4000);

describe("isAllowedHost", () => {
  it.each(["127.0.0.1:4000", "localhost:4000", "LOCALHOST:4000"])("allows %s", (host) =>
    expect(isAllowedHost(host, access)).toBe(true),
  );
  it.each([undefined, "", "evil.net:4000", "localhost", "localhost:5173"])("rejects %s", (host) =>
    expect(isAllowedHost(host, access)).toBe(false),
  );
});

describe("isAllowedOrigin", () => {
  it("allows the UI's own origin", () =>
    expect(isAllowedOrigin("http://localhost:4000", access, true)).toBe(true));

  it.each(["https://evil.net", "null", "http://localhost:5173", "https://localhost:4000"])(
    "rejects %s",
    (origin) => expect(isAllowedOrigin(origin, access, false)).toBe(false),
  );

  it("allows a missing Origin only where it is not required", () => {
    expect(isAllowedOrigin(undefined, access, false)).toBe(true);
    expect(isAllowedOrigin(undefined, access, true)).toBe(false);
  });

  it("allows the Vite origin only when its port is listed", () => {
    const dev = localAccess(4000, [4000, 5173]);
    expect(isAllowedOrigin("http://localhost:5173", dev, true)).toBe(true);
  });
});
