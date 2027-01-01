import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { surfaceClasses } from "@/lib/surface-classes";
import { formatDuration, formatFullCount } from "~/lib/analytics-format";
import { getPersonSessions, getSessionEvents } from "~/server/analytics/people";
import type { ProfileSubject } from "~/server/analytics/people-params";
import type { ProfileSession, SessionEvent } from "~/server/analytics/people-queries";

import { formatDateTime, formatTimeOfDay } from "./people-format";

const LIVE_REFRESH_MS = 60_000;

type PersonSessionsProps = {
  slug: string;
  subject: ProfileSubject;
  timeZone: string | null;
};

const eventTypeColors = {
  pageview: "blue",
  event: "violet",
  identify: "green",
  error: "red",
} as const;

const sourceOf = (session: ProfileSession): string => {
  if (session.utmSource) {
    return [session.utmSource, session.utmMedium, session.utmCampaign].filter(Boolean).join(" / ");
  }

  return session.referrer ?? "Direct";
};

function EventLabel({ event }: { event: SessionEvent }) {
  if (event.type === "pageview") {
    return <span className="truncate">{event.path}</span>;
  }

  if (event.type === "error") {
    return (
      <span className="truncate">
        {[event.errorName, event.errorMessage].filter(Boolean).join(": ") || "Error"}
        <span className="text-muted-foreground"> on {event.path}</span>
      </span>
    );
  }

  if (event.type === "identify") {
    return <span className="truncate">Identified</span>;
  }

  return (
    <span className="truncate">
      {event.name ?? "Event"}
      <span className="text-muted-foreground"> on {event.path}</span>
    </span>
  );
}

function SessionEvents({
  slug,
  subject,
  sessionId,
  timeZone,
}: {
  slug: string;
  subject: ProfileSubject;
  sessionId: string;
  timeZone: string | null;
}) {
  const events = useQuery({
    queryKey: ["people", slug, "session-events", subject, sessionId],
    queryFn: () => getSessionEvents({ data: { slug, subject, sessionId } }),
  });

  if (events.isPending) {
    return (
      <div className="grid gap-1 py-2 pl-7" aria-hidden>
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="bg-hover h-6 animate-pulse rounded-sm" />
        ))}
      </div>
    );
  }

  if (events.isError) {
    return (
      <p className="text-caption text-destructive py-2 pl-7">
        Could not load this session’s events.{" "}
        <button type="button" className="underline" onClick={() => void events.refetch()}>
          Retry
        </button>
      </p>
    );
  }

  return (
    <ol className="border-border ml-3 grid gap-0.5 border-l py-1.5 pl-4">
      {events.data.map((event) => (
        <li
          key={event.id}
          className="text-caption grid grid-cols-[4.5rem_5rem_1fr] items-center gap-2"
        >
          <span className="text-muted-foreground tabular-nums">
            {timeZone ? formatTimeOfDay(event.occurredAt, timeZone) : ""}
          </span>
          <span>
            <Badge
              size="compact"
              variant="dot"
              color={eventTypeColors[event.type as keyof typeof eventTypeColors] ?? "gray"}
            >
              {event.type}
            </Badge>
          </span>
          <span className="grid min-w-0" title={event.data ?? undefined}>
            <EventLabel event={event} />
          </span>
        </li>
      ))}
    </ol>
  );
}

function SessionRow({
  slug,
  subject,
  session,
  timeZone,
}: {
  slug: string;
  subject: ProfileSubject;
  session: ProfileSession;
  timeZone: string | null;
}) {
  const [open, setOpen] = useState(false);
  const panelId = `session-${session.sessionId}`;

  return (
    <li className="border-border border-b last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="hover:bg-hover grid w-full cursor-pointer grid-cols-[1rem_1fr_auto] items-center gap-x-3 gap-y-0.5 rounded-md px-2 py-2.5 text-left transition-colors duration-80"
      >
        <CaretRight
          size={12}
          weight="bold"
          aria-hidden
          className={`text-muted-foreground transition-transform duration-150 ${open ? "rotate-90" : ""}`}
        />
        <span className="grid min-w-0">
          <span className="text-body truncate">
            {timeZone ? formatDateTime(session.startedAt, timeZone) : "…"}
            <span className="text-muted-foreground"> · {formatDuration(session.durationMs)}</span>
          </span>
          <span className="text-caption text-muted-foreground truncate">
            {session.entryPage ?? "/"} · from {sourceOf(session)}
          </span>
        </span>
        <span className="text-caption text-muted-foreground flex flex-col items-end tabular-nums sm:flex-row sm:gap-3">
          <span>
            {formatFullCount(session.pageviews)} {session.pageviews === 1 ? "view" : "views"}
          </span>
          {session.customEvents > 0 ? (
            <span>
              {formatFullCount(session.customEvents)}{" "}
              {session.customEvents === 1 ? "event" : "events"}
            </span>
          ) : null}
          {session.errors > 0 ? (
            <span className="text-destructive">
              {formatFullCount(session.errors)} {session.errors === 1 ? "error" : "errors"}
            </span>
          ) : null}
        </span>
      </button>
      {open ? (
        <div id={panelId} className="px-2 pb-3">
          <SessionEvents
            slug={slug}
            subject={subject}
            sessionId={session.sessionId}
            timeZone={timeZone}
          />
        </div>
      ) : null}
    </li>
  );
}

export function PersonSessions({ slug, subject, timeZone }: PersonSessionsProps) {
  const sessions = useInfiniteQuery({
    queryKey: ["people", slug, "sessions", subject],
    queryFn: ({ pageParam }) =>
      getPersonSessions({ data: { slug, subject, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
    refetchInterval: LIVE_REFRESH_MS,
  });
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];

  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>Sessions</CardTitle>
        <CardDescription className="text-caption">
          Newest first. Open a session to see its events in order.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sessions.isPending ? (
          <div className="grid gap-1" aria-hidden>
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="bg-hover h-12 animate-pulse rounded-md" />
            ))}
          </div>
        ) : sessions.isError ? (
          <p className="text-body text-destructive py-6 text-center">
            Could not load sessions.{" "}
            <button type="button" className="underline" onClick={() => void sessions.refetch()}>
              Retry
            </button>
          </p>
        ) : rows.length === 0 ? (
          <p className="text-body text-muted-foreground py-6 text-center">
            No sessions with pageviews yet.
          </p>
        ) : (
          <div className="grid gap-3">
            <ol>
              {rows.map((session) => (
                <SessionRow
                  key={session.sessionId}
                  slug={slug}
                  subject={subject}
                  session={session}
                  timeZone={timeZone}
                />
              ))}
            </ol>
            {sessions.hasNextPage ? (
              <div>
                <Button
                  size="compact"
                  variant="secondary"
                  loading={sessions.isFetchingNextPage}
                  onClick={() => void sessions.fetchNextPage()}
                >
                  Load older sessions
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
