import { describe, expect, it } from "vitest";

import {
  computeChange,
  formatBucketLabel,
  formatCount,
  formatDuration,
  formatPercent,
} from "./analytics-format";

describe("analytics formatting", () => {
  it("formats bucket keys without converting time zones", () => {
    expect(formatBucketLabel("2026-03-29T02")).toBe("02:00");
    expect(formatBucketLabel("2026-03-29T14", "full")).toBe("Mar 29, 14:00");
    expect(formatBucketLabel("2026-12-31")).toBe("Dec 31");
    expect(formatBucketLabel("2026-12-31", "full")).toBe("Dec 31, 2026");
  });

  it("formats durations, percentages and counts", () => {
    expect(formatDuration(null)).toBe("–");
    expect(formatDuration(42_400)).toBe("42s");
    expect(formatDuration(125_000)).toBe("2m 5s");
    expect(formatDuration(3_725_000)).toBe("1h 2m");
    expect(formatPercent(0.4567)).toBe("46%");
    expect(formatPercent(null)).toBe("–");
    expect(formatCount(9_999)).toBe("9,999");
    expect(formatCount(12_345)).toBe("12.3K");
  });

  it("computes change against the previous period", () => {
    expect(computeChange(120, 100)).toEqual({ ratio: 0.2, direction: "up" });
    expect(computeChange(80, 100)).toEqual({ ratio: -0.2, direction: "down" });
    expect(computeChange(100, 100)?.direction).toBe("flat");
    expect(computeChange(5, 0)).toBeNull();
    expect(computeChange(null, 3)).toBeNull();
  });
});
