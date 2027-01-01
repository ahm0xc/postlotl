import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";

import { Banner, BannerActions, BannerAction, BannerDescription, BannerTitle } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { surfaceClasses } from "@/lib/surface-classes";
import {
  analyticsSearchSchema,
  type AnalyticsSearch,
  filtersFromSearch,
  rangeFromSearch,
  searchWithFilter,
  searchWithoutFilters,
  searchWithRange,
} from "~/components/analytics/analytics-search";
import { BreakdownPanel, type BreakdownTab } from "~/components/analytics/breakdown-panel";
import { DateRangePicker } from "~/components/analytics/date-range-picker";
import { FilterChips } from "~/components/analytics/filter-chips";
import { TimeSeriesChart, type ChartSeries } from "~/components/analytics/time-series-chart";
import { useAnalyticsQuery } from "~/components/analytics/use-analytics-query";
import { OnlineNow } from "~/components/web-analytics/online-now";
import { StatTiles } from "~/components/web-analytics/stat-tiles";
import type { FilterKey } from "~/server/analytics/filters";
import type { RangeInput } from "~/server/analytics/range";
import { getWebBreakdowns, getWebOverview } from "~/server/analytics/web-analytics";

export const Route = createFileRoute("/_dashboard/project/$projectSlug/web-analytics")({
  validateSearch: analyticsSearchSchema,
  component: WebAnalyticsPage,
});

const projectRoute = getRouteApi("/_dashboard/project/$projectSlug");

const LIVE_REFRESH_MS = 60_000;

const chartSeries: ChartSeries<"visitors" | "pageviews">[] = [
  { key: "visitors", label: "Visitors", colorVar: "--chart-visitors", area: true },
  { key: "pageviews", label: "Pageviews", colorVar: "--chart-pageviews" },
];

const panels: { title: string; tabs: BreakdownTab[] }[] = [
  {
    title: "Pages",
    tabs: [
      { key: "page", label: "Top pages", countLabel: "Views" },
      { key: "entry_page", label: "Entry", countLabel: "Sessions" },
      { key: "exit_page", label: "Exit", countLabel: "Sessions" },
    ],
  },
  {
    title: "Sources",
    tabs: [
      { key: "referrer", label: "Referrers" },
      { key: "utm_source", label: "Source" },
      { key: "utm_medium", label: "Medium" },
      { key: "utm_campaign", label: "Campaign" },
    ],
  },
  { title: "Countries", tabs: [{ key: "country", label: "Countries" }] },
  {
    title: "Devices",
    tabs: [
      { key: "browser", label: "Browser" },
      { key: "os", label: "OS" },
      { key: "device_type", label: "Device" },
    ],
  },
];

function WebAnalyticsPage() {
  const { project } = projectRoute.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const query = useAnalyticsQuery(project.slug, search);
  const range = rangeFromSearch(search);
  const filters = filtersFromSearch(search);
  const live = range.preset !== "custom";

  const overview = useQuery({
    queryKey: ["analytics", project.slug, "web-overview", query],
    queryFn: () => getWebOverview({ data: query! }),
    enabled: query !== null,
    placeholderData: keepPreviousData,
    refetchInterval: live ? LIVE_REFRESH_MS : false,
  });
  const breakdowns = useQuery({
    queryKey: ["analytics", project.slug, "web-breakdowns", query],
    queryFn: () => getWebBreakdowns({ data: query! }),
    enabled: query !== null,
    placeholderData: keepPreviousData,
    refetchInterval: live ? LIVE_REFRESH_MS : false,
  });

  function updateSearch(next: (current: AnalyticsSearch) => AnalyticsSearch) {
    void navigate({ search: next, replace: true });
  }

  function selectRange(next: RangeInput) {
    updateSearch((current) => searchWithRange(current, next));
  }

  function selectFilter(key: FilterKey, value: string | null) {
    updateSearch((current) => searchWithFilter(current, key, value ?? ""));
  }

  const summary = overview.data?.summary;
  const empty = summary !== undefined && !summary.hasEvents;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DateRangePicker value={range} timeZone={query?.timeZone ?? null} onChange={selectRange} />
        <div className="flex items-center gap-4">
          {query ? (
            <span className="text-micro text-muted-foreground hidden sm:inline">
              {query.timeZone}
            </span>
          ) : null}
          <OnlineNow slug={project.slug} />
        </div>
      </div>

      <FilterChips
        filters={filters}
        onRemove={(key) => updateSearch((current) => searchWithFilter(current, key, undefined))}
        onClear={() => updateSearch(searchWithoutFilters)}
      />

      {overview.isError || breakdowns.isError ? (
        <Banner status="error">
          <BannerTitle>Could not load analytics</BannerTitle>
          <BannerDescription>
            {(overview.error ?? breakdowns.error)?.message ?? "Something went wrong."}
          </BannerDescription>
          <BannerActions>
            <BannerAction
              onClick={() => {
                void overview.refetch();
                void breakdowns.refetch();
              }}
            >
              Retry
            </BannerAction>
          </BannerActions>
        </Banner>
      ) : null}

      {empty ? (
        <EmptyState slug={project.slug} />
      ) : (
        <div
          className="flex flex-col gap-5 [--chart-pageviews:#f47230] [--chart-visitors:#257de0] dark:[--chart-pageviews:#e76624] dark:[--chart-visitors:#338ced]"
          aria-busy={overview.isFetching || breakdowns.isFetching}
        >
          <StatTiles current={summary?.current} previous={summary?.previous} />

          <Card className={surfaceClasses(2, 1)}>
            <CardHeader>
              <CardTitle>Visitors and pageviews</CardTitle>
              <CardDescription className="text-caption">
                {overview.data?.range.bucket === "hour" ? "Hourly" : "Daily"}, by session start,
                in your time zone
              </CardDescription>
            </CardHeader>
            <CardContent>
              {overview.data ? (
                <TimeSeriesChart
                  label="Visitors and pageviews over time"
                  series={chartSeries}
                  points={overview.data.timeseries}
                />
              ) : (
                <div className="bg-hover h-[268px] animate-pulse rounded-md" aria-hidden />
              )}
            </CardContent>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            {panels.map((panel) => (
              <BreakdownPanel
                key={panel.title}
                title={panel.title}
                tabs={panel.tabs}
                rowsFor={(key) => breakdowns.data?.dimensions[key]}
                totalVisitors={breakdowns.data?.totalVisitors ?? 0}
                loading={breakdowns.isPending}
                activeFilters={filters}
                onSelect={selectFilter}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({ slug }: { slug: string }) {
  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>No events yet</CardTitle>
        <CardDescription>
          Add the tracking script to your site and visits will show up here within a few seconds.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="secondary" size="compact">
          <Link
            to="/project/$projectSlug/settings"
            params={{ projectSlug: slug }}
            search={{ tab: "tracking" }}
          >
            Get the tracking snippet
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
