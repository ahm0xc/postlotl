import { z } from "zod";

import { rangeFromSearch, searchWithRange } from "~/components/analytics/analytics-search";
import {
  type ActivityEventType,
  type ActivityFilters,
  type ActivityQuery,
  activityEventTypes,
} from "~/server/analytics/activity-query";
import { MAX_FILTER_VALUE_LENGTH } from "~/server/analytics/filters";
import { type RangeInput, rangePresets } from "~/server/analytics/range";

const optionalText = z.string().min(1).max(MAX_FILTER_VALUE_LENGTH).optional().catch(undefined);
const optionalDate = z.string().max(10).optional().catch(undefined);

const typesParam = z
  .array(z.string())
  .max(activityEventTypes.length * 2)
  .transform((values) => {
    const known = activityEventTypes.filter((type) => values.includes(type));
    return known.length > 0 ? known : undefined;
  })
  .optional()
  .catch(undefined);

export const activitySearchSchema = z.object({
  range: z.enum(rangePresets).optional().catch(undefined),
  from: optionalDate,
  to: optionalDate,
  types: typesParam,
  name: optionalText,
  path: optionalText,
  q: optionalText,
  visitor: optionalText,
  person: optionalText,
  session: optionalText,
});

export type ActivitySearch = z.infer<typeof activitySearchSchema>;

export const activityTextFilterKeys = [
  "person",
  "visitor",
  "session",
  "name",
  "path",
  "q",
] as const;

export type ActivityTextFilterKey = (typeof activityTextFilterKeys)[number];

export const activityFilterLabels: Record<ActivityTextFilterKey, string> = {
  person: "Person",
  visitor: "Visitor",
  session: "Session",
  name: "Event name",
  path: "Path",
  q: "Search",
};

export const activityRangeFromSearch = (search: ActivitySearch): RangeInput =>
  rangeFromSearch(search);

export const activityFiltersFromSearch = (search: ActivitySearch): ActivityFilters => ({
  types: search.types as ActivityEventType[] | undefined,
  name: search.name,
  path: search.path,
  search: search.q,
  visitor: search.visitor,
  person: search.person,
  session: search.session,
});

export const activityQueryFromSearch = (
  slug: string,
  timeZone: string,
  search: ActivitySearch,
): ActivityQuery => ({
  slug,
  timeZone,
  range: activityRangeFromSearch(search),
  filters: Object.fromEntries(
    Object.entries(activityFiltersFromSearch(search)).filter(([, value]) => value !== undefined),
  ),
});

export const activitySearchWithRange = (
  search: ActivitySearch,
  range: RangeInput,
): ActivitySearch => ({ ...search, ...searchWithRange({}, range) });

export const activitySearchWithoutFilters = (search: ActivitySearch): ActivitySearch => ({
  range: search.range,
  from: search.from,
  to: search.to,
});

export const hasActivityFilters = (search: ActivitySearch): boolean =>
  search.types !== undefined || activityTextFilterKeys.some((key) => search[key] !== undefined);
