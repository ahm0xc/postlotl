import { formatFilterValue } from "~/components/analytics/filter-labels";
import type {
  ActivityEvent,
  ActivityEventType,
  EventData,
} from "~/server/analytics/activity-query";

export const eventTypeLabels: Record<ActivityEventType, string> = {
  pageview: "Pageview",
  event: "Event",
  identify: "Identify",
  performance: "Performance",
  error: "Error",
  heatmap_click: "Heatmap click",
  heatmap_scroll: "Heatmap scroll",
};

export const eventTypeColors = {
  pageview: "blue",
  event: "violet",
  identify: "emerald",
  performance: "amber",
  error: "red",
  heatmap_click: "gray",
  heatmap_scroll: "gray",
} as const satisfies Record<ActivityEventType, string>;

export type VitalKey = "lcp" | "inp" | "cls" | "fcp" | "ttfb";

export const vitalLabels: Record<VitalKey, string> = {
  lcp: "LCP",
  inp: "INP",
  cls: "CLS",
  fcp: "FCP",
  ttfb: "TTFB",
};

export const formatMilliseconds = (ms: number): string =>
  ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`;

export const formatVital = (key: VitalKey, value: number): string =>
  key === "cls" ? value.toFixed(3) : formatMilliseconds(value);

const summaryVitals: VitalKey[] = ["lcp", "inp", "cls"];

export const SHORT_VISITOR_LENGTH = 8;

export const shortVisitorId = (visitorId: string): string =>
  visitorId.slice(0, SHORT_VISITOR_LENGTH);

export type EventSummary = { primary: string; secondary: string | null };

const pageLabel = (event: ActivityEvent): EventSummary => ({
  primary: event.path,
  secondary: event.title || null,
});

export const summarizeEvent = (event: ActivityEvent): EventSummary => {
  switch (event.type) {
    case "pageview":
      return pageLabel(event);
    case "event":
      return { primary: event.name ?? "Unnamed event", secondary: event.path };
    case "identify":
      return {
        primary: `Identified as ${event.eventDistinctId ?? event.personDistinctId ?? "unknown"}`,
        secondary: `Visitor ${shortVisitorId(event.visitorId)}`,
      };
    case "performance": {
      const vitals = summaryVitals.flatMap((key) => {
        const value = event[key];
        return value === null ? [] : [`${vitalLabels[key]} ${formatVital(key, value)}`];
      });

      return {
        primary: vitals.length > 0 ? vitals.join(" · ") : "No vitals recorded",
        secondary: event.path,
      };
    }
    case "error":
      return {
        primary: [event.errorName, event.errorMessage].filter(Boolean).join(": ") || "Error",
        secondary: event.path,
      };
    case "heatmap_click":
      return {
        primary:
          event.heatmapSelector ?? `Click at ${event.heatmapX ?? "?"}, ${event.heatmapY ?? "?"}`,
        secondary: event.path,
      };
    case "heatmap_scroll":
      return {
        primary: `Scrolled ${event.heatmapScrollPct ?? 0}%`,
        secondary: event.path,
      };
  }
};

export const personLabel = (event: ActivityEvent): { label: string; identified: boolean } =>
  event.personDistinctId
    ? { label: event.personDistinctId, identified: true }
    : { label: shortVisitorId(event.visitorId), identified: false };

export const contextParts = (event: ActivityEvent): string[] =>
  [
    event.country ? formatFilterValue("country", event.country) : null,
    event.browser,
    event.os,
    event.deviceType ? formatFilterValue("device_type", event.deviceType) : null,
  ].filter((part): part is string => Boolean(part));

const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "narrow" });

const RELATIVE_STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 7],
  ["week", 4.345],
  ["month", 12],
  ["year", Number.POSITIVE_INFINITY],
];

export const formatRelativeTime = (instant: number, now: number): string => {
  let value = (instant - now) / 1000;

  if (Math.abs(value) < 5) {
    return "just now";
  }

  for (const [unit, size] of RELATIVE_STEPS) {
    if (Math.abs(value) < size) {
      return relativeFormat.format(Math.round(value), unit);
    }

    value /= size;
  }

  return relativeFormat.format(Math.round(value), "year");
};

const exactFormatters = new Map<string, Intl.DateTimeFormat>();

export const formatExactTime = (instant: number, timeZone: string): string => {
  let formatter = exactFormatters.get(timeZone);

  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
      hourCycle: "h23",
      timeZoneName: "short",
    });
    exactFormatters.set(timeZone, formatter);
  }

  return formatter.format(new Date(instant));
};

export const formatDataValue = (value: unknown): string => {
  if (value === null) {
    return "null";
  }

  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return JSON.stringify(value);
};

export const flattenData = (data: EventData, prefix = ""): [key: string, value: string][] =>
  Object.entries(data).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;

    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? flattenData(value, path)
      : [[path, formatDataValue(value)] as [string, string]];
  });
