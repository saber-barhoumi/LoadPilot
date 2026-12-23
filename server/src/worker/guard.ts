import { randomBytes } from "node:crypto";
import { VERIFY_PATH } from "@loadpilot/shared";

// ---- Target URL rules ----

/** Hostnames as `URL.hostname` reports them; these need no ownership check. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class GuardError extends Error {}

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

export function parseTargetUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new GuardError("Enter a full URL, such as http://localhost:3000.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new GuardError("Only http and https URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new GuardError("Remove the user name and password from the URL.");
  }
  return url;
}

// ---- Ownership verification ----

/** Accepts a bare hostname only: no scheme, port, path or credentials. */
export function parseHostname(input: string): string {
  let url: URL;
  try {
    url = new URL(`https://${input}`);
  } catch {
    throw new GuardError("Enter a valid hostname, such as staging.example.com.");
  }
  if (/[/\\?#@\s]/.test(input) || url.port || url.hostname !== input.toLowerCase()) {
    throw new GuardError("Enter only the hostname, such as staging.example.com.");
  }
  return url.hostname;
}

export function generateToken(): string {
  return `loadpilot-${randomBytes(32).toString("hex")}`;
}

export function verificationUrl(hostname: string): string {
  return `https://${hostname}${VERIFY_PATH}`;
}

export interface OwnershipResult {
  verified: boolean;
  message: string;
}

const VERIFY_TIMEOUT_MS = 10_000;

/** Reads at most `limit` bytes, so a huge or endless response cannot exhaust memory. */
async function readLimited(response: Response, limit: number): Promise<string | null> {
  if (!response.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) return null; // leaving the loop cancels the stream
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The host must serve exactly `token`, without redirecting. */
export async function checkOwnership(
  hostname: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OwnershipResult> {
  const url = verificationUrl(hostname);
  const fail = (message: string): OwnershipResult => ({ verified: false, message });
  try {
    const response = await fetchImpl(url, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      const redirected = response.status >= 300 && response.status < 400;
      return fail(
        redirected
          ? `${url} redirects (HTTP ${response.status}). It must return the token directly.`
          : `${url} returned HTTP ${response.status}.`,
      );
    }
    const body = await readLimited(response, Buffer.byteLength(token));
    if (body !== token) {
      return fail(
        `${url} does not return exactly the token. Check for extra text or a trailing line break.`,
      );
    }
    return { verified: true, message: `Ownership of ${hostname} is verified.` };
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return fail(`${url} did not answer within ${VERIFY_TIMEOUT_MS / 1000} seconds.`);
    }
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    return fail(`Could not reach ${url}: ${cause instanceof Error ? cause.message : cause}`);
  }
}

// ---- Browser request rules ----

const NETWORK_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);
const INLINE_PROTOCOLS = new Set(["about:", "data:", "blob:"]);

/** True when the browser may load `requestUrl` while testing `hostname`. */
export function isAllowedRequest(requestUrl: string, hostname: string): boolean {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return false;
  }
  if (INLINE_PROTOCOLS.has(url.protocol)) return true;
  return NETWORK_PROTOCOLS.has(url.protocol) && url.hostname === hostname;
}

// ---- Local API access rules ----

export interface LocalAccess {
  hosts: ReadonlySet<string>;
  origins: ReadonlySet<string>;
}

/** `uiPorts` are the ports that serve the UI: the server itself, plus Vite in development. */
export function localAccess(port: number, uiPorts: number[] = [port]): LocalAccess {
  const names = ["localhost", "127.0.0.1"];
  return {
    hosts: new Set(names.map((name) => `${name}:${port}`)),
    origins: new Set(uiPorts.flatMap((p) => names.map((name) => `http://${name}:${p}`))),
  };
}

/** Rejecting unknown Host values defeats DNS rebinding. */
export function isAllowedHost(host: string | undefined, access: LocalAccess): boolean {
  return host !== undefined && access.hosts.has(host.toLowerCase());
}

/**
 * Browsers send Origin with every WebSocket and every state-changing request,
 * but not with same-origin GETs, so only those may omit it.
 */
export function isAllowedOrigin(
  origin: string | undefined,
  access: LocalAccess,
  required: boolean,
): boolean {
  return origin === undefined ? !required : access.origins.has(origin.toLowerCase());
}
