import { z } from "zod";

import type { SqlParams } from "./sql";

export const filterKeys = [
  "page",
  "entry_page",
  "exit_page",
  "referrer",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "country",
  "browser",
  "os",
  "device_type",
] as const;

export type FilterKey = (typeof filterKeys)[number];

export const MAX_FILTER_VALUE_LENGTH = 512;

export const filterValueSchema = z.string().max(MAX_FILTER_VALUE_LENGTH);

export const filtersSchema = z
  .object({
    page: filterValueSchema.optional(),
    entry_page: filterValueSchema.optional(),
    exit_page: filterValueSchema.optional(),
    referrer: filterValueSchema.optional(),
    utm_source: filterValueSchema.optional(),
    utm_medium: filterValueSchema.optional(),
    utm_campaign: filterValueSchema.optional(),
    country: filterValueSchema.optional(),
    browser: filterValueSchema.optional(),
    os: filterValueSchema.optional(),
    device_type: filterValueSchema.optional(),
  })
  .strict() satisfies z.ZodType<Partial<Record<FilterKey, string>>>;

export type AnalyticsFilters = Partial<Record<FilterKey, string>>;

export const isFilterKey = (value: string): value is FilterKey =>
  (filterKeys as readonly string[]).includes(value);

export const parseFilters = (source: Record<string, unknown>): AnalyticsFilters => {
  const filters: AnalyticsFilters = {};

  for (const key of filterKeys) {
    const value = source[key];

    if (typeof value === "string" && value.length <= MAX_FILTER_VALUE_LENGTH) {
      filters[key] = value;
    }
  }

  return filters;
};

export const activeFilters = (filters: AnalyticsFilters): [FilterKey, string][] =>
  filterKeys.flatMap((key) => {
    const value = filters[key];
    return value === undefined ? [] : [[key, value] as [FilterKey, string]];
  });

export const sessionFilterColumns: Record<Exclude<FilterKey, "page">, string> = {
  entry_page: "entry_page",
  exit_page: "exit_page",
  referrer: "referrer",
  utm_source: "utm_source",
  utm_medium: "utm_medium",
  utm_campaign: "utm_campaign",
  country: "country",
  browser: "browser",
  os: "os",
  device_type: "device_type",
};

export const buildSessionFilterClause = (
  filters: AnalyticsFilters,
  params: SqlParams,
  alias = "s",
): string => {
  const conditions = activeFilters(filters).map(([key, value]) => {
    if (key === "page") {
      return `list_contains(${alias}.paths, ${params.add(value)})`;
    }

    const column = `${alias}.${sessionFilterColumns[key]}`;

    return value === "" ? `${column} IS NULL` : `${column} = ${params.add(value)}`;
  });

  return conditions.length > 0 ? conditions.join(" AND ") : "TRUE";
};
