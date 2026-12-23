import type { IterationStatus, RunStats } from "@loadpilot/shared";

export class StatsTracker {
  #successes = 0;
  #slow = 0;
  #failures = 0;
  #totalLoadMs = 0;

  record(status: IterationStatus, durationMs: number): void {
    if (status === "success" || status === "slow") {
      if (status === "success") this.#successes++;
      else this.#slow++;
      this.#totalLoadMs += durationMs;
    } else {
      this.#failures++;
    }
  }

  snapshot(): RunStats {
    const loads = this.#successes + this.#slow;
    return {
      successes: this.#successes,
      slow: this.#slow,
      failures: this.#failures,
      avgLoadMs: loads === 0 ? null : Math.round(this.#totalLoadMs / loads),
    };
  }
}
