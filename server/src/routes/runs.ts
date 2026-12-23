import { DEFAULT_RUN_CONFIG, RUN_LIMITS } from "@loadpilot/shared";
import { Router } from "express";
import { z } from "zod";
import { HttpError, parseBody } from "../lib/httpError.js";
import type { SessionStore } from "../lib/sessionStore.js";
import type { TokenStore } from "../lib/tokenStore.js";
import { GuardError, parseTargetUrl } from "../worker/guard.js";
import { RunConflictError, type Runner } from "../worker/runner.js";
import { requireOwnership, type CheckOwnership } from "./verify.js";

type LimitedField = keyof typeof RUN_LIMITS;

function limited(field: LimitedField, integer = false) {
  const { min, max } = RUN_LIMITS[field];
  const message = `Enter ${integer ? "a whole number" : "a number"} from ${min} to ${max}.`;
  const number = integer ? z.int(message) : z.number(message);
  return number.min(min, message).max(max, message).default(DEFAULT_RUN_CONFIG[field]);
}

export const runConfigSchema = z
  .strictObject({
    targetUrl: z.string("Enter a URL.").trim().max(2048, "The URL is too long."),
    iterations: limited("iterations", true),
    intervalSec: limited("intervalSec"),
    jitterSec: limited("jitterSec"),
    timeoutSec: limited("timeoutSec"),
    slowThresholdMs: limited("slowThresholdMs", true),
    maxConsecutiveFailures: limited("maxConsecutiveFailures", true),
    headless: z.boolean().default(DEFAULT_RUN_CONFIG.headless),
    sessionMode: z.enum(["guest", "saved"]).default(DEFAULT_RUN_CONFIG.sessionMode),
    sessionName: z.string().optional(),
  })
  .superRefine((config, ctx) => {
    try {
      parseTargetUrl(config.targetUrl);
    } catch (error) {
      if (!(error instanceof GuardError)) throw error;
      ctx.addIssue({ code: "custom", path: ["targetUrl"], message: error.message });
    }
    if (config.sessionMode === "saved" && !config.sessionName) {
      ctx.addIssue({ code: "custom", path: ["sessionName"], message: "Choose a saved session." });
    }
  });

export function runRoutes(
  runner: Runner,
  tokens: TokenStore,
  sessions: SessionStore,
  check?: CheckOwnership,
): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const config = parseBody(runConfigSchema, req.body);
    if (runner.active) throw new RunConflictError("A run is already active.");

    const { hostname } = parseTargetUrl(config.targetUrl);
    if (config.sessionMode === "saved") {
      const { host } = await sessions.read(config.sessionName!);
      if (host !== hostname) {
        const message = `This session was recorded for ${host} and cannot be used on ${hostname}.`;
        throw new HttpError(400, message, { sessionName: message });
      }
    }
    await requireOwnership(hostname, tokens, check);
    // start() checks again, in case another run started during the checks above.
    res.status(201).json(runner.start(config));
  });

  router.get("/current", (_req, res) => {
    res.json(runner.snapshot());
  });

  for (const action of ["pause", "resume", "stop"] as const) {
    router.post(`/current/${action}`, (_req, res) => {
      res.json(runner[action]());
    });
  }

  return router;
}
