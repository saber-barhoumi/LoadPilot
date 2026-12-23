// ---- Run configuration ----

export type SessionMode = "guest" | "saved";

export interface RunConfig {
  targetUrl: string;
  iterations: number;
  intervalSec: number;
  jitterSec: number;
  timeoutSec: number;
  slowThresholdMs: number;
  maxConsecutiveFailures: number;
  headless: boolean;
  sessionMode: SessionMode;
  /** Required when sessionMode is "saved". */
  sessionName?: string;
}

/** Inclusive limits. The server enforces them; the UI only mirrors them. */
export const RUN_LIMITS = {
  iterations: { min: 1, max: 1000 },
  intervalSec: { min: 2, max: 3600 },
  jitterSec: { min: 0, max: 5 },
  timeoutSec: { min: 1, max: 120 },
  slowThresholdMs: { min: 100, max: 120_000 },
  maxConsecutiveFailures: { min: 1, max: 50 },
} as const;

export const DEFAULT_RUN_CONFIG: RunConfig = {
  targetUrl: "http://localhost:3000",
  iterations: 100,
  intervalSec: 5,
  jitterSec: 1,
  timeoutSec: 15,
  slowThresholdMs: 3000,
  maxConsecutiveFailures: 5,
  headless: true,
  sessionMode: "guest",
};
