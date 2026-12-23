import { DEFAULT_RUN_CONFIG, RUN_LIMITS } from "@loadpilot/shared";
import { z } from "zod";
import { GuardError, parseTargetUrl } from "../worker/guard.js";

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
