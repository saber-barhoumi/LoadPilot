import type { IterationStatus, RunConfig } from "@loadpilot/shared";
import type { VisitResult } from "./browser.js";

const MIN_INTERVAL_MS = 2000;

export function classify(result: VisitResult, slowThresholdMs: number): IterationStatus {
  if (result.httpStatus !== null && result.httpStatus >= 400) return "http_error";
  if (result.error) return result.error.kind === "timeout" ? "timeout" : "network_error";
  return result.durationMs > slowThresholdMs ? "slow" : "success";
}

/** Interval ± jitter, never below 2 seconds. */
export function nextDelayMs(
  config: Pick<RunConfig, "intervalSec" | "jitterSec">,
  random: () => number = Math.random,
): number {
  const jitter = (random() * 2 - 1) * config.jitterSec;
  return Math.max(MIN_INTERVAL_MS, Math.round((config.intervalSec + jitter) * 1000));
}
