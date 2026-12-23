import type { VerifyCheckResponse, VerifyTokenResponse } from "@loadpilot/shared";
import { Router } from "express";
import { z } from "zod";
import { HttpError, parseBody } from "../lib/httpError.js";
import type { TokenStore } from "../lib/tokenStore.js";
import {
  checkOwnership,
  isLoopbackHost,
  parseHostname,
  verificationUrl,
  type OwnershipResult,
} from "../worker/guard.js";

export type CheckOwnership = (hostname: string, token: string) => Promise<OwnershipResult>;

const hostBody = z.object({ host: z.string().trim().min(1, "Enter a hostname.").max(253) });

export async function verifyHost(
  hostname: string,
  tokens: TokenStore,
  check: CheckOwnership = checkOwnership,
): Promise<OwnershipResult> {
  if (isLoopbackHost(hostname)) {
    return { verified: true, message: "This computer needs no verification." };
  }
  const token = await tokens.get(hostname);
  if (!token) {
    return { verified: false, message: `Verify that you own ${hostname} before testing it.` };
  }
  return check(hostname, token);
}

/** Runs before every test and recording; an earlier success is never reused. */
export async function requireOwnership(
  hostname: string,
  tokens: TokenStore,
  check?: CheckOwnership,
): Promise<void> {
  const result = await verifyHost(hostname, tokens, check);
  if (!result.verified) throw new HttpError(403, result.message, { targetUrl: result.message });
}

export function verifyRoutes(tokens: TokenStore, check?: CheckOwnership): Router {
  const router = Router();

  router.post("/token", async (req, res) => {
    const host = parseHostname(parseBody(hostBody, req.body).host);
    if (isLoopbackHost(host)) throw new HttpError(400, "This computer needs no verification.");
    const token = await tokens.getOrCreate(host);
    res.json({ host, token, url: verificationUrl(host) } satisfies VerifyTokenResponse);
  });

  router.post("/check", async (req, res) => {
    const host = parseHostname(parseBody(hostBody, req.body).host);
    res.json({ host, ...(await verifyHost(host, tokens, check)) } satisfies VerifyCheckResponse);
  });

  return router;
}
