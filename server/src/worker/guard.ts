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
