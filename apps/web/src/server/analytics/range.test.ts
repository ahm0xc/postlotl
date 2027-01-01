import { describe, expect, it } from "vitest";

import { bucketSizeFor, fillBuckets, listBucketKeys, rangeSchema, resolveRange } from "./range";

const at = (iso: string) => Date.parse(iso);

describe("resolveRange", () => {
  it("starts today at local midnight and compares with the same elapsed time yesterday", () => {
    const now = at("2026-06-15T10:30:00Z");
    const range = resolveRange({ preset: "today" }, "Europe/Berlin", now);

    expect(new Date(range.start).toISOString()).toBe("2026-06-14T22:00:00.000Z");
    expect(range.end).toBe(now);
    expect(new Date(range.previousStart).toISOString()).toBe("2026-06-14T09:30:00.000Z");
    expect(range.previousEnd).toBe(range.start);
    expect(range.bucket).toBe("hour");
  });

  it("covers the last seven local days including today with day buckets", () => {
    const now = at("2026-06-15T02:00:00Z");
    const range = resolveRange({ preset: "7d" }, "America/New_York", now);

    expect(new Date(range.start).toISOString()).toBe("2026-06-08T04:00:00.000Z");
    expect(range.bucket).toBe("day");
    expect(listBucketKeys(range)).toEqual([
      "2026-06-08",
      "2026-06-09",
      "2026-06-10",
      "2026-06-11",
      "2026-06-12",
      "2026-06-13",
      "2026-06-14",
    ]);
  });

  it("treats custom dates as inclusive local days", () => {
    const range = resolveRange(
      { preset: "custom", from: "2026-03-01", to: "2026-03-02" },
      "Asia/Kolkata",
      at("2026-06-01T00:00:00Z"),
    );

    expect(new Date(range.start).toISOString()).toBe("2026-02-28T18:30:00.000Z");
    expect(new Date(range.end).toISOString()).toBe("2026-03-02T18:30:00.000Z");
    expect(range.bucket).toBe("hour");
    expect(listBucketKeys(range)).toHaveLength(48);
    expect(listBucketKeys(range)[0]).toBe("2026-03-01T00");
  });

  it("uses day buckets once a range is longer than two days", () => {
    expect(bucketSizeFor(0, 2 * 86_400_000)).toBe("hour");
    expect(bucketSizeFor(0, 2 * 86_400_000 + 1)).toBe("day");
  });

  it("keeps the 24 hour range anchored to now", () => {
    const now = at("2026-06-15T10:30:00Z");
    const range = resolveRange({ preset: "24h" }, "UTC", now);
    const keys = listBucketKeys(range);

    expect(range.start).toBe(now - 86_400_000);
    expect(keys[0]).toBe("2026-06-14T10");
    expect(keys.at(-1)).toBe("2026-06-15T10");
    expect(keys).toHaveLength(25);
  });
});

describe("listBucketKeys across daylight saving changes", () => {
  it("has 23 hourly buckets on a spring-forward day", () => {
    const range = resolveRange(
      { preset: "custom", from: "2026-03-29", to: "2026-03-29" },
      "Europe/Berlin",
      at("2026-06-01T00:00:00Z"),
    );
    const keys = listBucketKeys(range);

    expect(range.end - range.start).toBe(23 * 3_600_000);
    expect(keys).toHaveLength(23);
    expect(keys).not.toContain("2026-03-29T02");
  });

  it("merges the repeated hour on a fall-back day", () => {
    const range = resolveRange(
      { preset: "custom", from: "2026-10-25", to: "2026-10-25" },
      "Europe/Berlin",
      at("2026-11-01T00:00:00Z"),
    );

    expect(range.end - range.start).toBe(25 * 3_600_000);
    expect(listBucketKeys(range)).toHaveLength(24);
  });

  it("counts each local day once across a DST change", () => {
    const range = resolveRange(
      { preset: "custom", from: "2026-03-27", to: "2026-03-31" },
      "Europe/Berlin",
      at("2026-06-01T00:00:00Z"),
    );

    expect(listBucketKeys(range)).toEqual([
      "2026-03-27",
      "2026-03-28",
      "2026-03-29",
      "2026-03-30",
      "2026-03-31",
    ]);
  });
});

describe("fillBuckets", () => {
  it("returns every key in order and fills gaps with empty rows", () => {
    const filled = fillBuckets(
      ["a", "b", "c"],
      [
        { bucket: "c", value: 3 },
        { bucket: "a", value: 1 },
        { bucket: "z", value: 9 },
      ],
      (bucket) => ({ bucket, value: 0 }),
    );

    expect(filled).toEqual([
      { bucket: "a", value: 1 },
      { bucket: "b", value: 0 },
      { bucket: "c", value: 3 },
    ]);
  });
});

describe("rangeSchema", () => {
  it("rejects custom ranges that are missing, reversed or too long", () => {
    expect(rangeSchema.safeParse({ preset: "custom" }).success).toBe(false);
    expect(
      rangeSchema.safeParse({ preset: "custom", from: "2026-02-02", to: "2026-02-01" }).success,
    ).toBe(false);
    expect(
      rangeSchema.safeParse({ preset: "custom", from: "2024-01-01", to: "2026-01-01" }).success,
    ).toBe(false);
    expect(
      rangeSchema.safeParse({ preset: "custom", from: "2026-02-30", to: "2026-03-01" }).success,
    ).toBe(false);
    expect(
      rangeSchema.safeParse({ preset: "custom", from: "2026-02-01", to: "2026-02-01" }).success,
    ).toBe(true);
    expect(rangeSchema.safeParse({ preset: "yesterday" }).success).toBe(false);
  });
});
