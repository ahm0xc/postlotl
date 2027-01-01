import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import {
  Banner,
  BannerAction,
  BannerActions,
  BannerDescription,
  BannerTitle,
} from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { surfaceClasses } from "@/lib/surface-classes";
import { useViewerTimeZone } from "~/components/analytics/use-analytics-query";
import { PeopleEmptyState } from "~/components/people/people-empty-state";
import {
  AnonymousVisitorsTable,
  IdentifiedPeopleTable,
  PeopleTableSkeleton,
} from "~/components/people/people-table";
import { formatFullCount } from "~/lib/analytics-format";
import { getPeopleList, getPeopleOverview } from "~/server/analytics/people";
import {
  cursorSchema,
  DEFAULT_PEOPLE_SORT,
  type PeopleSort,
  peopleSorts,
  type PeopleView,
  peopleViews,
  searchTermSchema,
} from "~/server/analytics/people-params";

const peopleSearchSchema = z.object({
  view: z.enum(peopleViews).optional().catch(undefined),
  q: searchTermSchema.optional().catch(undefined),
  sort: z.enum(peopleSorts).optional().catch(undefined),
  cursor: cursorSchema.optional().catch(undefined),
});

type PeopleSearch = z.infer<typeof peopleSearchSchema>;

export const Route = createFileRoute("/_dashboard/project/$projectSlug/people/")({
  validateSearch: peopleSearchSchema,
  component: PeoplePage,
});

const projectRoute = getRouteApi("/_dashboard/project/$projectSlug");

const LIVE_REFRESH_MS = 30_000;
const SEARCH_DEBOUNCE_MS = 300;

const sortLabels: Record<PeopleSort, string> = {
  last_seen: "Last seen",
  first_seen: "First seen",
  events: "Most events",
};

const viewLabels: Record<PeopleView, string> = {
  identified: "Identified",
  anonymous: "Anonymous",
};

function PeoplePage() {
  const { project } = projectRoute.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const timeZone = useViewerTimeZone();
  const view = search.view ?? "identified";
  const sort = search.sort ?? DEFAULT_PEOPLE_SORT;
  const [draft, setDraft] = useState(search.q ?? "");
  const sentQuery = useRef(search.q ?? "");

  useEffect(() => {
    if ((search.q ?? "") !== sentQuery.current) {
      sentQuery.current = search.q ?? "";
      setDraft(search.q ?? "");
    }
  }, [search.q]);

  useEffect(() => {
    const next = draft.trim();

    if (next === (search.q ?? "")) {
      return;
    }

    const timer = setTimeout(() => {
      sentQuery.current = next;
      void navigate({
        search: (current: PeopleSearch) => ({
          ...current,
          q: next.length > 0 ? next : undefined,
          cursor: undefined,
        }),
        replace: true,
      });
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [draft, search.q, navigate]);

  const overview = useQuery({
    queryKey: ["people", project.slug, "overview"],
    queryFn: () => getPeopleOverview({ data: { slug: project.slug } }),
    refetchInterval: LIVE_REFRESH_MS,
  });
  const list = useQuery({
    queryKey: ["people", project.slug, "list", view, sort, search.q ?? "", search.cursor ?? ""],
    queryFn: () =>
      getPeopleList({
        data: { slug: project.slug, view, sort, search: search.q, cursor: search.cursor },
      }),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE_REFRESH_MS,
  });

  function updateSearch(patch: Partial<PeopleSearch>, replace = true) {
    void navigate({ search: (current: PeopleSearch) => ({ ...current, ...patch }), replace });
  }

  const data = list.data?.view === view ? list.data : undefined;
  const noPeopleAtAll =
    view === "identified" && overview.data?.identified === 0 && !search.q && !search.cursor;
  const counts: Record<PeopleView, number | undefined> = {
    identified: overview.data?.identified,
    anonymous: overview.data?.anonymous,
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="People view" className="flex gap-1">
          {peopleViews.map((candidate) => (
            <Button
              key={candidate}
              size="compact"
              variant={candidate === view ? "secondary" : "ghost"}
              aria-pressed={candidate === view}
              onClick={() =>
                updateSearch(
                  {
                    view: candidate === "identified" ? undefined : candidate,
                    q: undefined,
                    cursor: undefined,
                  },
                  false,
                )
              }
            >
              {viewLabels[candidate]}
              {counts[candidate] === undefined ? null : (
                <span className="text-muted-foreground tabular-nums">
                  {formatFullCount(counts[candidate])}
                </span>
              )}
            </Button>
          ))}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Input
            type="search"
            size="compact"
            aria-label={view === "identified" ? "Search people" : "Search visitors"}
            placeholder={
              view === "identified" ? "Search id, name, email, traits" : "Search visitor id"
            }
            className="min-w-0 flex-1 sm:w-64"
            value={draft}
            maxLength={200}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Select
            value={sort}
            onValueChange={(value) =>
              updateSearch({
                sort: value === DEFAULT_PEOPLE_SORT ? undefined : (value as PeopleSort),
                cursor: undefined,
              })
            }
            size="compact"
          >
            <SelectTrigger aria-label="Sort by" className="w-36" />
            <SelectContent>
              {peopleSorts.map((candidate, index) => (
                <SelectItem key={candidate} index={index} value={candidate}>
                  {sortLabels[candidate]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {list.isError || overview.isError ? (
        <Banner status="error">
          <BannerTitle>Could not load people</BannerTitle>
          <BannerDescription>
            {(list.error ?? overview.error)?.message ?? "Something went wrong."}
          </BannerDescription>
          <BannerActions>
            <BannerAction
              onClick={() => {
                void list.refetch();
                void overview.refetch();
              }}
            >
              Retry
            </BannerAction>
          </BannerActions>
        </Banner>
      ) : null}

      {noPeopleAtAll ? (
        <PeopleEmptyState slug={project.slug} hasEvents={overview.data?.hasEvents ?? false} />
      ) : (
        <Card className={surfaceClasses(2, 1)} aria-busy={list.isFetching}>
          <CardContent className="p-0">
            {data ? (
              data.rows.length === 0 ? (
                <p className="text-body text-muted-foreground px-4 py-10 text-center">
                  {search.q
                    ? `No ${view === "identified" ? "people" : "visitors"} match “${search.q}”.`
                    : search.cursor
                      ? "No more results."
                      : view === "identified"
                        ? "No identified people yet."
                        : "No anonymous visitors. Every tracked visitor has been identified."}
                </p>
              ) : data.view === "identified" ? (
                <IdentifiedPeopleTable slug={project.slug} rows={data.rows} timeZone={timeZone} />
              ) : (
                <AnonymousVisitorsTable slug={project.slug} rows={data.rows} timeZone={timeZone} />
              )
            ) : list.isError ? null : (
              <PeopleTableSkeleton />
            )}
          </CardContent>
        </Card>
      )}

      {data && !noPeopleAtAll ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-caption text-muted-foreground">
            {search.q
              ? `${formatFullCount(data.total)} ${data.total === 1 ? "match" : "matches"}`
              : `${formatFullCount(data.total)} ${view === "identified" ? (data.total === 1 ? "person" : "people") : data.total === 1 ? "visitor" : "visitors"}`}
            {data.searchTruncated
              ? " · showing the 1,000 most recently identified, refine the search to narrow it"
              : ""}
            {timeZone ? ` · times in ${timeZone}` : ""}
          </p>
          <div className="flex gap-2">
            {search.cursor ? (
              <Button
                size="compact"
                variant="ghost"
                onClick={() => updateSearch({ cursor: undefined }, false)}
              >
                First page
              </Button>
            ) : null}
            <Button
              size="compact"
              variant="secondary"
              disabled={!data.nextCursor || list.isPlaceholderData}
              onClick={() => updateSearch({ cursor: data.nextCursor ?? undefined }, false)}
            >
              Next page
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
