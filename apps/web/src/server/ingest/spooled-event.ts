import type { DeviceType } from "./enrich";

export const spooledEventTypes = [
  "pageview",
  "event",
  "identify",
  "performance",
  "error",
  "heatmap_click",
  "heatmap_scroll",
] as const;

export type SpooledEventType = (typeof spooledEventTypes)[number];

export type SpooledEvent = {
  id: string;
  projectId: string;
  type: SpooledEventType;
  sessionId: string;
  visitorId: string;
  distinctId: string | null;
  personId: string | null;
  name: string | null;
  url: string;
  hostname: string | null;
  path: string;
  query: string | null;
  hash: string | null;
  referrerDomain: string | null;
  referrerPath: string | null;
  title: string;
  screen: string;
  language: string;
  timezone: string;
  browser: string | null;
  browserVersion: string | null;
  os: string | null;
  deviceType: DeviceType | null;
  country: string | null;
  region: string | null;
  city: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  clickIdType: string | null;
  clickId: string | null;
  data: Record<string, unknown> | null;
  lcp: number | null;
  inp: number | null;
  cls: number | null;
  fcp: number | null;
  ttfb: number | null;
  duration: number | null;
  errorName: string | null;
  errorMessage: string | null;
  errorStack: string | null;
  errorSource: string | null;
  errorLine: number | null;
  errorColumn: number | null;
  heatmapX: number | null;
  heatmapY: number | null;
  heatmapPageWidth: number | null;
  heatmapPageHeight: number | null;
  heatmapViewportWidth: number | null;
  heatmapViewportHeight: number | null;
  heatmapScrollPct: number | null;
  heatmapSelector: string | null;
  userAgent: string;
  occurredAt: number;
  receivedAt: number;
};
