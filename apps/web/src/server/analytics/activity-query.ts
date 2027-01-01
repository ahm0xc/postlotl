import { z } from "zod";

import { type SpooledEventType, spooledEventTypes } from "../ingest/spooled-event";
import { MAX_FILTER_VALUE_LENGTH } from "./filters";
import { rangeSchema } from "./range";
import { timeZoneSchema } from "./timezone";

export const activityEventTypes = spooledEventTypes;

export type ActivityEventType = SpooledEventType;

export const defaultActivityEventTypes: readonly ActivityEventType[] = activityEventTypes.filter(
  (type) => type !== "heatmap_click" && type !== "heatmap_scroll",
);

export const ACTIVITY_PAGE_SIZE = 50;
export const MAX_ACTIVITY_PAGE_SIZE = 200;

const CURSOR_PATTERN =
  /^(\d{1,17})_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export type ActivityCursor = { micros: bigint; id: string };

export const encodeActivityCursor = (micros: bigint | number | string, id: string): string =>
  `${String(micros)}_${id}`;

export const decodeActivityCursor = (value: string): ActivityCursor | null => {
  const match = CURSOR_PATTERN.exec(value);
  return match ? { micros: BigInt(match[1]!), id: match[2]! } : null;
};

export const activityCursorSchema = z
  .string()
  .max(64)
  .refine((value) => decodeActivityCursor(value) !== null, "Invalid cursor");

const filterValue = z.string().min(1).max(MAX_FILTER_VALUE_LENGTH);

export const activityFiltersSchema = z
  .object({
    types: z.array(z.enum(activityEventTypes)).max(activityEventTypes.length).optional(),
    name: filterValue.optional(),
    path: filterValue.optional(),
    search: filterValue.optional(),
    visitor: filterValue.optional(),
    person: filterValue.optional(),
    session: filterValue.optional(),
  })
  .strict();

export type ActivityFilters = z.infer<typeof activityFiltersSchema>;

export const activityQuerySchema = z.object({
  slug: z.string().min(1).max(128),
  range: rangeSchema,
  timeZone: timeZoneSchema,
  filters: activityFiltersSchema.default({}),
});

export type ActivityQuery = z.infer<typeof activityQuerySchema>;

export const activityPageInputSchema = activityQuerySchema.extend({
  before: activityCursorSchema.nullish(),
  limit: z.number().int().min(1).max(MAX_ACTIVITY_PAGE_SIZE).default(ACTIVITY_PAGE_SIZE),
});

export const activityNewerInputSchema = activityQuerySchema.extend({
  after: activityCursorSchema.nullish(),
  limit: z.number().int().min(1).max(MAX_ACTIVITY_PAGE_SIZE).default(MAX_ACTIVITY_PAGE_SIZE),
});

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type EventData = { [key: string]: JsonValue };

export type ActivityEvent = {
  id: string;
  cursor: string;
  type: ActivityEventType;
  occurredAt: number;
  receivedAt: number;
  sessionId: string;
  visitorId: string;
  personDistinctId: string | null;
  eventDistinctId: string | null;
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
  deviceType: string | null;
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
  data: EventData | null;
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
  heatmapScrollPct: number | null;
  heatmapSelector: string | null;
  userAgent: string;
};

export type ActivityPage = {
  events: ActivityEvent[];
  nextCursor: string | null;
  projectHasEvents: boolean;
};

export type ActivityNewer = {
  events: ActivityEvent[];
  hasMore: boolean;
};
