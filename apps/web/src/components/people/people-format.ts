import { formatFilterValue } from "~/components/analytics/filter-labels";

const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

const dateTimeFormatter = (timeZone: string, withSeconds: boolean) => {
  const key = `${timeZone}|${withSeconds}`;
  let formatter = dateTimeFormatters.get(key);

  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: withSeconds ? "2-digit" : undefined,
      hourCycle: "h23",
    });
    dateTimeFormatters.set(key, formatter);
  }

  return formatter;
};

export const formatDateTime = (instant: number, timeZone: string): string =>
  dateTimeFormatter(timeZone, false).format(new Date(instant));

export const formatTimeOfDay = (instant: number, timeZone: string): string =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(instant));

const relativeSteps: [limitSeconds: number, divisor: number, unit: string][] = [
  [60, 1, "s"],
  [3_600, 60, "m"],
  [86_400, 3_600, "h"],
  [86_400 * 30, 86_400, "d"],
  [86_400 * 365, 86_400 * 30, "mo"],
];

export const formatRelative = (instant: number, now: number): string => {
  const seconds = Math.max(0, Math.round((now - instant) / 1000));

  if (seconds < 30) {
    return "just now";
  }

  for (const [limit, divisor, unit] of relativeSteps) {
    if (seconds < limit) {
      return `${Math.floor(seconds / divisor)}${unit} ago`;
    }
  }

  return `${Math.floor(seconds / (86_400 * 365))}y ago`;
};

export const formatCountry = (code: string | null): string | null =>
  code ? formatFilterValue("country", code) : null;

export const formatDevice = (parts: {
  deviceType: string | null;
  browser: string | null;
  os?: string | null;
}): string | null => {
  const device = parts.deviceType ? formatFilterValue("device_type", parts.deviceType) : null;
  const software = [parts.browser, parts.os].filter(Boolean).join(" on ");
  const label = [device, software].filter(Boolean).join(" · ");

  return label.length > 0 ? label : null;
};
