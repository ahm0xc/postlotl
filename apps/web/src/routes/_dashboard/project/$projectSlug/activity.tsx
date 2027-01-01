import { ArrowUp } from "@phosphor-icons/react/dist/ssr";
import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  Banner,
  BannerAction,
  BannerActions,
  BannerDescription,
  BannerTitle,
} from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { surfaceClasses } from "@/lib/surface-classes";
import {
  activityFilterLabels,
  activityQueryFromSearch,
  activityRangeFromSearch,
  type ActivitySearch,
  activitySearchSchema,
  activitySearchWithoutFilters,
  activitySearchWithRange,
  activityTextFilterKeys,
  type ActivityTextFilterKey,
  hasActivityFilters,
} from "~/components/activity/activity-search";
import { EventTypePicker, TextFilterInput } from "~/components/activity/activity-toolbar";
import { eventTypeLabels } from "~/components/activity/event-format";
import { EventRow } from "~/components/activity/event-row";
import { LIVE_POLL_MS, useActivityFeed } from "~/components/activity/use-activity-feed";
import { DateRangePicker } from "~/components/analytics/date-range-picker";
import { type FilterChipItem, FilterChipList } from "~/components/analytics/filter-chips";
import { useViewerTimeZone } from "~/components/analytics/use-analytics-query";
import type { RangeInput } from "~/server/analytics/range";

export const Route = createFileRoute("/_dashboard/project/$projectSlug/activity")({
  validateSearch: activitySearchSchema,
  component: ActivityPage,
});

const projectRoute = getRouteApi("/_dashboard/project/$projectSlug");

const TOP_THRESHOLD_PX = 48;
const RELATIVE_TIME_TICK_MS = 15_000;
const SKELETON_ROWS = 8;

type ChipKey = ActivityTextFilterKey | "types";

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}

function ActivityPage() {
  const { project } = projectRoute.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const timeZone = useViewerTimeZone();
  const range = activityRangeFromSearch(search);
  const liveAvailable = range.preset !== "custom";
  const [liveEnabled, setLiveEnabled] = useState(true);
  const live = liveAvailable && liveEnabled;
  const now = useNow(RELATIVE_TIME_TICK_MS);

  const query = useMemo(
    () => (timeZone ? activityQueryFromSearch(project.slug, timeZone, search) : null),
    [project.slug, timeZone, search],
  );
  const { events, pages, fresh, projectHasEvents } = useActivityFeed(query, live);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const newestIdRef = useRef<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const pinnedIndex = pinnedId === null ? -1 : events.findIndex((event) => event.id === pinnedId);
  const hiddenCount = pinnedIndex > 0 ? pinnedIndex : 0;
  const visibleEvents = hiddenCount > 0 ? events.slice(hiddenCount) : events;

  useEffect(() => {
    newestIdRef.current = visibleEvents[0]?.id ?? null;
  });

  useEffect(() => {
    setPinnedId(null);
    setExpandedId(null);
  }, [query]);

  useEffect(() => {
    const onScroll = () => {
      const atTop = window.scrollY < TOP_THRESHOLD_PX;
      setPinnedId((current) => (atTop ? null : (current ?? newestIdRef.current)));
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;

  useEffect(() => {
    const sentinel = sentinelRef.current;

    if (!sentinel || !hasNextPage) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) {
          void fetchNextPage();
        }
      },
      { rootMargin: "600px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  function updateSearch(next: (current: ActivitySearch) => ActivitySearch) {
    void navigate({ search: next, replace: true });
  }

  function selectRange(next: RangeInput) {
    updateSearch((current) => activitySearchWithRange(current, next));
  }

  function setText(key: ActivityTextFilterKey, value: string | undefined) {
    updateSearch((current) => ({ ...current, [key]: value }));
  }

  function showNewEvents() {
    setPinnedId(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const chips: FilterChipItem<ChipKey>[] = [
    ...(search.types
      ? [
          {
            key: "types" as const,
            label: search.types.length === 1 ? "Type" : "Types",
            value: search.types.map((type) => eventTypeLabels[type]).join(", "),
          },
        ]
      : []),
    ...activityTextFilterKeys.flatMap((key) => {
      const value = search[key];
      return value === undefined ? [] : [{ key, label: activityFilterLabels[key], value }];
    }),
  ];

  const filtered = hasActivityFilters(search);
  const loading = query === null || pages.isPending;
  const error = pages.error ?? (live ? fresh.error : null);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker value={range} timeZone={timeZone} onChange={selectRange} />
          <EventTypePicker
            value={search.types}
            onChange={(types) => updateSearch((current) => ({ ...current, types }))}
          />
        </div>
        <div className="flex items-center gap-3">
          {timeZone ? (
            <span className="text-micro text-muted-foreground hidden sm:inline">{timeZone}</span>
          ) : null}
          <LiveToggle
            available={liveAvailable}
            enabled={live}
            onToggle={() => setLiveEnabled((current) => !current)}
          />
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <TextFilterInput
          icon
          label="Search events"
          placeholder="Search name, path, title or error"
          value={search.q}
          onCommit={(value) => setText("q", value)}
        />
        <TextFilterInput
          label="Event name"
          placeholder="Event name"
          value={search.name}
          onCommit={(value) => setText("name", value)}
        />
        <TextFilterInput
          label="Path"
          placeholder="Path, e.g. /pricing"
          value={search.path}
          onCommit={(value) => setText("path", value)}
        />
      </div>

      <FilterChipList
        items={chips}
        onRemove={(key) => updateSearch((current) => ({ ...current, [key]: undefined }))}
        onClear={() => updateSearch(activitySearchWithoutFilters)}
      />

      {error ? (
        <Banner status="error">
          <BannerTitle>Could not load activity</BannerTitle>
          <BannerDescription>{error.message || "Something went wrong."}</BannerDescription>
          <BannerActions>
            <BannerAction
              onClick={() => {
                void (pages.error ? pages.refetch() : fresh.refetch());
              }}
            >
              Retry
            </BannerAction>
          </BannerActions>
        </Banner>
      ) : null}

      {hiddenCount > 0 ? (
        <div className="z-sticky pointer-events-none sticky top-16 -mt-4 flex h-0 justify-center">
          <Button
            size="compact"
            variant="primary"
            className="shadow-surface-3 pointer-events-auto"
            onClick={showNewEvents}
          >
            <ArrowUp size={14} aria-hidden />
            {hiddenCount === 1 ? "1 new event" : `${hiddenCount} new events`}
          </Button>
        </div>
      ) : null}

      {!loading && !pages.isError && events.length === 0 ? (
        projectHasEvents ? (
          <NoMatches
            filtered={filtered}
            range={range}
            onWiden={() => selectRange({ preset: "90d" })}
            onClear={() => updateSearch(activitySearchWithoutFilters)}
          />
        ) : (
          <NoEventsYet slug={project.slug} />
        )
      ) : (
        <Card className={`${surfaceClasses(2, 1)} overflow-hidden p-0`}>
          <div className="text-micro text-muted-foreground border-border hidden border-b px-3 py-2 md:grid md:grid-cols-[5.5rem_7.5rem_minmax(0,1fr)_minmax(0,11rem)_minmax(0,13rem)_1rem] md:gap-x-3">
            <span>Time</span>
            <span>Type</span>
            <span>Event</span>
            <span>Person</span>
            <span>Context</span>
            <span />
          </div>
          {loading ? (
            <ul aria-hidden className="grid">
              {Array.from({ length: SKELETON_ROWS }, (_, index) => (
                <li key={index} className="border-border border-b px-3 py-2.5 last:border-b-0">
                  <div className="bg-hover h-8 animate-pulse rounded-md" />
                </li>
              ))}
            </ul>
          ) : (
            <ol aria-label="Events, newest first" aria-busy={pages.isFetching}>
              {visibleEvents.map((event) => (
                <EventRow
                  key={event.id}
                  event={event}
                  projectSlug={project.slug}
                  timeZone={timeZone ?? "UTC"}
                  now={now}
                  expanded={expandedId === event.id}
                  onToggle={() =>
                    setExpandedId((current) => (current === event.id ? null : event.id))
                  }
                />
              ))}
            </ol>
          )}
        </Card>
      )}

      {events.length > 0 ? (
        <div ref={sentinelRef} className="flex justify-center pb-4">
          {hasNextPage ? (
            <Button
              variant="ghost"
              size="compact"
              loading={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
            >
              Load older events
            </Button>
          ) : (
            <span className="text-caption text-muted-foreground">
              {`Showing all ${events.length.toLocaleString("en-US")} events in this range`}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}

function LiveToggle({
  available,
  enabled,
  onToggle,
}: {
  available: boolean;
  enabled: boolean;
  onToggle: () => void;
}) {
  const description = !available
    ? "Live updates are off for custom ranges"
    : enabled
      ? `Checking for new events every ${LIVE_POLL_MS / 1000} seconds`
      : "Live updates paused";

  return (
    <Button
      variant={enabled ? "secondary" : "ghost"}
      size="compact"
      aria-pressed={enabled}
      disabled={!available}
      title={description}
      onClick={onToggle}
    >
      <span
        aria-hidden
        className={`size-2 rounded-full ${enabled ? "bg-[#22c55e]" : "bg-muted-foreground/50"}`}
      />
      {enabled ? "Live" : "Paused"}
    </Button>
  );
}

function NoEventsYet({ slug }: { slug: string }) {
  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>No events yet</CardTitle>
        <CardDescription>
          Add the tracking script to your site and events will show up here within a few seconds.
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

function NoMatches({
  filtered,
  range,
  onWiden,
  onClear,
}: {
  filtered: boolean;
  range: RangeInput;
  onWiden: () => void;
  onClear: () => void;
}) {
  const canWiden = range.preset !== "90d" && range.preset !== "custom";

  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>No matching events</CardTitle>
        <CardDescription>
          {filtered
            ? "Nothing in this range matches the current filters."
            : "No events were recorded in this range."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {canWiden ? (
          <Button variant="secondary" size="compact" onClick={onWiden}>
            Show the last 90 days
          </Button>
        ) : null}
        {filtered ? (
          <Button variant="ghost" size="compact" onClick={onClear}>
            Clear filters
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
