import { z } from "zod";

import {
  type AnalyticsFilters,
  type FilterKey,
  filterValueSchema,
  parseFilters,
} from "~/server/analytics/filters";
import {
  DEFAULT_RANGE_PRESET,
  type RangeInput,
  rangePresets,
  rangeSchema,
} from "~/server/analytics/range";

const optionalFilter = filterValueSchema.optional().catch(undefined);
const optionalDate = z.string().max(10).optional().catch(undefined);

export const analyticsSearchSchema = z.object({
  range: z.enum(rangePresets).optional().catch(undefined),
  from: optionalDate,
  to: optionalDate,
  page: optionalFilter,
  entry_page: optionalFilter,
  exit_page: optionalFilter,
  referrer: optionalFilter,
  utm_source: optionalFilter,
  utm_medium: optionalFilter,
  utm_campaign: optionalFilter,
  country: optionalFilter,
  browser: optionalFilter,
  os: optionalFilter,
  device_type: optionalFilter,
});

export type AnalyticsSearch = z.infer<typeof analyticsSearchSchema>;

export const rangeFromSearch = (search: AnalyticsSearch): RangeInput => {
  const parsed = rangeSchema.safeParse({
    preset: search.range ?? DEFAULT_RANGE_PRESET,
    from: search.from,
    to: search.to,
  });

  return parsed.success ? parsed.data : { preset: DEFAULT_RANGE_PRESET };
};

export const filtersFromSearch = (search: AnalyticsSearch): AnalyticsFilters =>
  parseFilters(search);

export const searchWithRange = (search: AnalyticsSearch, range: RangeInput): AnalyticsSearch => ({
  ...search,
  range: range.preset === DEFAULT_RANGE_PRESET ? undefined : range.preset,
  from: range.preset === "custom" ? range.from : undefined,
  to: range.preset === "custom" ? range.to : undefined,
});

export const searchWithFilter = (
  search: AnalyticsSearch,
  key: FilterKey,
  value: string | undefined,
): AnalyticsSearch => ({ ...search, [key]: value });

export const searchWithoutFilters = (search: AnalyticsSearch): AnalyticsSearch => ({
  range: search.range,
  from: search.from,
  to: search.to,
});
