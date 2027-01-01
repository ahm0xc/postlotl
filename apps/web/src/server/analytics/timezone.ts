import { z } from "zod";

const TIME_ZONE_PATTERN = /^(UTC|[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){1,2})$/;

export const isValidTimeZone = (value: string): boolean => {
  if (value.length > 64 || !TIME_ZONE_PATTERN.test(value)) {
    return false;
  }

  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone !== "";
  } catch {
    return false;
  }
};

export const timeZoneSchema = z.string().refine(isValidTimeZone, "Unknown time zone");

export type WallTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterFor = (timeZone: string): Intl.DateTimeFormat => {
  let formatter = formatters.get(timeZone);

  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }

  return formatter;
};

export const toWallTime = (instant: number, timeZone: string): WallTime => {
  const parts: Record<string, number> = {};

  for (const part of formatterFor(timeZone).formatToParts(new Date(instant))) {
    if (part.type !== "literal") {
      parts[part.type] = Number(part.value);
    }
  }

  return {
    year: parts.year!,
    month: parts.month!,
    day: parts.day!,
    hour: parts.hour! % 24,
    minute: parts.minute!,
  };
};

const zoneOffsetMs = (instant: number, timeZone: string): number => {
  const wall = toWallTime(instant, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);

  return asUtc - Math.floor(instant / 60_000) * 60_000;
};

export const wallTimeToInstant = (wall: WallTime, timeZone: string): number => {
  const guess = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  const firstOffset = zoneOffsetMs(guess, timeZone);
  const candidate = guess - firstOffset;
  const secondOffset = zoneOffsetMs(candidate, timeZone);

  return secondOffset === firstOffset ? candidate : guess - secondOffset;
};

export type LocalDate = { year: number; month: number; day: number };

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

export const formatLocalDate = ({ year, month, day }: LocalDate): string =>
  `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

export const parseLocalDate = (value: string): LocalDate | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return null;
  }

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));

  return check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
    ? { year, month, day }
    : null;
};

export const addLocalDays = (date: LocalDate, days: number): LocalDate => {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));

  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

export const localDateOf = (instant: number, timeZone: string): LocalDate => {
  const { year, month, day } = toWallTime(instant, timeZone);
  return { year, month, day };
};

export const startOfLocalDay = (date: LocalDate, timeZone: string): number =>
  wallTimeToInstant({ ...date, hour: 0, minute: 0 }, timeZone);

export const formatLocalHour = (wall: WallTime): string =>
  `${formatLocalDate(wall)}T${pad(wall.hour)}`;
