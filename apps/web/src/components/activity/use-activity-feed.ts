import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { getActivityPage, getNewerActivity } from "~/server/analytics/activity-feed";
import type { ActivityEvent, ActivityQuery } from "~/server/analytics/activity-query";

export const LIVE_POLL_MS = 5_000;
const CATCH_UP_POLL_MS = 500;

type LiveEvents = { events: ActivityEvent[]; hasMore: boolean };

export function useActivityFeed(query: ActivityQuery | null, live: boolean) {
  const queryClient = useQueryClient();
  const pagesKey = ["analytics", query?.slug, "activity", query] as const;
  const liveKey = ["analytics", query?.slug, "activity-live", query] as const;

  const pages = useInfiniteQuery({
    queryKey: pagesKey,
    queryFn: ({ pageParam }) => getActivityPage({ data: { ...query!, before: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: query !== null,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const newestLoaded = pages.data?.pages[0]?.events[0]?.cursor ?? null;

  const fresh = useQuery({
    queryKey: liveKey,
    queryFn: async (): Promise<LiveEvents> => {
      const previous = queryClient.getQueryData<LiveEvents>(liveKey);
      const after = previous?.events[0]?.cursor ?? newestLoaded;
      const result = await getNewerActivity({ data: { ...query!, after } });

      return {
        events:
          result.events.length > 0
            ? [...result.events, ...(previous?.events ?? [])]
            : (previous?.events ?? []),
        hasMore: result.hasMore,
      };
    },
    enabled: live && query !== null && pages.isSuccess,
    refetchInterval: (current) => (current.state.data?.hasMore ? CATCH_UP_POLL_MS : LIVE_POLL_MS),
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: false,
  });

  const events = useMemo(() => {
    const seen = new Set<string>();
    const merged: ActivityEvent[] = [];

    for (const event of [
      ...(fresh.data?.events ?? []),
      ...(pages.data?.pages.flatMap((page) => page.events) ?? []),
    ]) {
      if (!seen.has(event.id)) {
        seen.add(event.id);
        merged.push(event);
      }
    }

    return merged;
  }, [fresh.data, pages.data]);

  return {
    events,
    pages,
    fresh,
    projectHasEvents: pages.data?.pages[0]?.projectHasEvents ?? true,
  };
}
