import { z } from "zod";

import {
  addLocalDays,
  formatLocalDate,
  formatLocalHour,
  localDateOf,
  parseLocalDate,
  startOfLocalDay,
  toWallTime,
} from "./timezone";

export const rangePresets = ["today", "24h", "7d", "30d", "90d", "custom"] as const;

export type RangePreset = (typeof rangePresets)[number];

export const DEFAULT_RANGE_PRESET: RangePreset = "7d";

export const MAX_CUSTOM_RANGE_DAYS = 400;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const HOURLY_BUCKET_LIMIT_MS = 2 * DAY_MS;
const BUCKET_SCAN_STEP_MS = 15 * 60_000;

const customRangeDays = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;

const localDateString = z.string().refine((value) => parseLocalDate(value) !== null, {
  message: "Expected a YYYY-MM-DD date",
});

export const rangeSchema = z
  .object({
    preset: z.enum(rangePresets),
    from: localDateString.optional(),
    to: localDateString.optional(),
  })
  .refine(
    (range) =>
      range.preset !== "custom" ||
      (range.from !== undefined && range.to !== undefined && range.from <= range.to),
    { message: "A custom range needs from <= to" },
  )
  .refine(
    (range) =>
      range.preset !== "custom" ||
      !range.from ||
      !range.to ||
      customRangeDays(range.from, range.to) <= MAX_CUSTOM_RANGE_DAYS,
    { message: `A custom range can span at most ${MAX_CUSTOM_RANGE_DAYS} days` },
  );

export type RangeInput = z.infer<typeof rangeSchema>;

export type BucketSize = "hour" | "day";

export type ResolvedRange = {
  start: number;
  end: number;
  previousStart: number;
  previousEnd: number;
  bucket: BucketSize;
  timeZone: string;
};

const lastDays = (days: number, now: number, timeZone: string) => ({
  start: startOfLocalDay(addLocalDays(localDateOf(now, timeZone), -(days - 1)), timeZone),
  end: now,
});

const resolveBounds = (range: RangeInput, now: number, timeZone: string) => {
  switch (range.preset) {
    case "today":
      return lastDays(1, now, timeZone);
    case "24h":
      return { start: now - DAY_MS, end: now };
    case "7d":
      return lastDays(7, now, timeZone);
    case "30d":
      return lastDays(30, now, timeZone);
    case "90d":
      return lastDays(90, now, timeZone);
    case "custom": {
      const from = parseLocalDate(range.from ?? "");
      const to = parseLocalDate(range.to ?? "");

      if (!from || !to) {
        throw new Error("A custom range needs from and to dates");
      }

      return {
        start: startOfLocalDay(from, timeZone),
        end: startOfLocalDay(addLocalDays(to, 1), timeZone),
      };
    }
  }
};

export const bucketSizeFor = (start: number, end: number): BucketSize =>
  end - start <= HOURLY_BUCKET_LIMIT_MS ? "hour" : "day";

export const resolveRange = (range: RangeInput, timeZone: string, now: number): ResolvedRange => {
  const { start, end } = resolveBounds(range, now, timeZone);
  const length = end - start;

  return {
    start,
    end,
    previousStart: start - length,
    previousEnd: start,
    bucket: bucketSizeFor(start, end),
    timeZone,
  };
};

export const bucketKeyOf = (instant: number, bucket: BucketSize, timeZone: string): string =>
  bucket === "hour"
    ? formatLocalHour(toWallTime(instant, timeZone))
    : formatLocalDate(localDateOf(instant, timeZone));

export const listBucketKeys = ({ start, end, bucket, timeZone }: ResolvedRange): string[] => {
  if (end <= start) {
    return [];
  }

  if (bucket === "day") {
    const keys: string[] = [];
    const last = formatLocalDate(localDateOf(end - 1, timeZone));
    let date = localDateOf(start, timeZone);

    for (let key = formatLocalDate(date); key <= last; key = formatLocalDate(date)) {
      keys.push(key);
      date = addLocalDays(date, 1);
    }

    return keys;
  }

  const keys = new Set<string>();

  for (let instant = start; instant < end; instant += BUCKET_SCAN_STEP_MS) {
    keys.add(bucketKeyOf(instant, "hour", timeZone));
  }

  keys.add(bucketKeyOf(end - 1, "hour", timeZone));

  return [...keys];
};

export const fillBuckets = <Row extends { bucket: string }>(
  keys: readonly string[],
  rows: readonly Row[],
  empty: (bucket: string) => Row,
): Row[] => {
  const byKey = new Map(rows.map((row) => [row.bucket, row]));
  return keys.map((key) => byKey.get(key) ?? empty(key));
};
