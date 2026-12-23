import { expect, it } from "vitest";
import { StatsTracker } from "../src/lib/stats.js";

it("has no average before the first load", () => {
  expect(new StatsTracker().snapshot()).toEqual({
    successes: 0,
    slow: 0,
    failures: 0,
    avgLoadMs: null,
  });
});

it("averages successful and slow loads only", () => {
  const stats = new StatsTracker();
  stats.record("success", 100);
  stats.record("slow", 300);
  stats.record("timeout", 15_000);
  stats.record("http_error", 5);
  stats.record("network_error", 5);
  expect(stats.snapshot()).toEqual({ successes: 1, slow: 1, failures: 3, avgLoadMs: 200 });
});
