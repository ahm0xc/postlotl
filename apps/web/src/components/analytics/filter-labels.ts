import type { FilterKey } from "~/server/analytics/filters";

export const filterLabels: Record<FilterKey, string> = {
  page: "Page",
  entry_page: "Entry page",
  exit_page: "Exit page",
  referrer: "Referrer",
  utm_source: "UTM source",
  utm_medium: "UTM medium",
  utm_campaign: "UTM campaign",
  country: "Country",
  browser: "Browser",
  os: "OS",
  device_type: "Device",
};

const regionNames =
  typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null;

const countryName = (code: string): string => {
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
};

const emptyLabels: Partial<Record<FilterKey, string>> = {
  referrer: "Direct / none",
  utm_source: "(none)",
  utm_medium: "(none)",
  utm_campaign: "(none)",
};

export const formatFilterValue = (key: FilterKey, value: string | null): string => {
  if (value === null || value === "") {
    return emptyLabels[key] ?? "Unknown";
  }

  if (key === "country") {
    return countryName(value);
  }

  if (key === "device_type") {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  return value;
};
