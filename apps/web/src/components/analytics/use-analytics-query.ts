import { useEffect, useMemo, useState } from "react";

import type { AnalyticsQuery } from "~/server/analytics/query";
import { isValidTimeZone } from "~/server/analytics/timezone";

import { type AnalyticsSearch, filtersFromSearch, rangeFromSearch } from "./analytics-search";

export const useViewerTimeZone = (): string | null => {
  const [timeZone, setTimeZone] = useState<string | null>(null);

  useEffect(() => {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setTimeZone(detected && isValidTimeZone(detected) ? detected : "UTC");
  }, []);

  return timeZone;
};

export const useAnalyticsQuery = (slug: string, search: AnalyticsSearch): AnalyticsQuery | null => {
  const timeZone = useViewerTimeZone();

  return useMemo(
    () =>
      timeZone
        ? {
            slug,
            timeZone,
            range: rangeFromSearch(search),
            filters: filtersFromSearch(search),
          }
        : null,
    [slug, timeZone, search],
  );
};
