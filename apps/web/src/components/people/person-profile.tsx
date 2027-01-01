import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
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
import { useViewerTimeZone } from "~/components/analytics/use-analytics-query";
import { formatCount, formatFullCount } from "~/lib/analytics-format";
import { shortVisitorId } from "~/lib/person-identity";
import { getPersonProfile } from "~/server/analytics/people";
import type { ProfileSubject } from "~/server/analytics/people-params";
import type { ProfilePerson, TraitEntry } from "~/server/analytics/people-profile";
import type {
  ProfileSummary,
  ProfileVisitor,
  RankedValue,
} from "~/server/analytics/people-queries";

import { formatCountry, formatDevice } from "./people-format";
import { PersonSessions } from "./person-sessions";
import { PersonTime } from "./person-time";

const LIVE_REFRESH_MS = 30_000;

type PersonProfileViewProps = {
  slug: string;
  subject: ProfileSubject;
};

function BackToPeople({ slug, anonymous }: { slug: string; anonymous: boolean }) {
  return (
    <Button asChild variant="ghost" size="compact" leadingIcon={ArrowLeft}>
      <Link
        to="/project/$projectSlug/people"
        params={{ projectSlug: slug }}
        search={anonymous ? { view: "anonymous" } : {}}
      >
        {anonymous ? "Anonymous visitors" : "People"}
      </Link>
    </Button>
  );
}

function SummaryTiles({
  summary,
  timeZone,
}: {
  summary: ProfileSummary | undefined;
  timeZone: string | null;
}) {
  const tiles: {
    label: string;
    value: (summary: ProfileSummary) => ReactNode;
    danger?: boolean;
  }[] = [
    {
      label: "First seen",
      value: (data) => <PersonTime instant={data.firstSeen} timeZone={timeZone} />,
    },
    {
      label: "Last seen",
      value: (data) => <PersonTime instant={data.lastSeen} timeZone={timeZone} relative />,
    },
    { label: "Sessions", value: (data) => formatCount(data.sessions) },
    { label: "Pageviews", value: (data) => formatCount(data.pageviews) },
    { label: "Custom events", value: (data) => formatCount(data.customEvents) },
    { label: "Errors", value: (data) => formatCount(data.errors), danger: true },
  ];

  return (
    <dl className="shadow-surface-1 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-[var(--border)] sm:grid-cols-3 xl:grid-cols-6">
      {tiles.map((tile) => (
        <div key={tile.label} className="bg-surface-2 grid min-w-0 gap-1 px-4 py-3">
          <dt className="text-caption text-muted-foreground truncate">{tile.label}</dt>
          <dd
            className={`text-title truncate font-medium tabular-nums ${tile.danger && summary && summary.errors > 0 ? "text-destructive" : ""}`}
          >
            {summary ? (
              tile.value(summary)
            ) : (
              <span className="bg-hover block h-6 w-16 animate-pulse rounded-md" />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function TraitValue({ trait }: { trait: TraitEntry }) {
  if (trait.kind === "null") {
    return <span className="text-muted-foreground">null</span>;
  }

  if (trait.kind === "json") {
    return <code className="text-caption font-mono break-all">{trait.value}</code>;
  }

  return (
    <span className={`break-words ${trait.kind === "text" ? "" : "font-mono tabular-nums"}`}>
      {trait.value}
    </span>
  );
}

function TraitsCard({ person }: { person: ProfilePerson }) {
  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>Traits</CardTitle>
        <CardDescription className="text-caption">
          Merged from every identify() call.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {person.traits.length === 0 ? (
          <p className="text-body text-muted-foreground py-2">
            No traits were sent for this person.
          </p>
        ) : (
          <dl className="grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-2">
            {person.traits.map((trait) => (
              <div key={trait.key} className="contents">
                <dt className="text-caption text-muted-foreground truncate pt-px" title={trait.key}>
                  {trait.key}
                </dt>
                <dd className="text-body min-w-0">
                  <TraitValue trait={trait} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function VisitorsCard({
  slug,
  visitors,
  timeZone,
  linked,
}: {
  slug: string;
  visitors: ProfileVisitor[];
  timeZone: string | null;
  linked: boolean;
}) {
  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>{linked ? "Devices" : "Device"}</CardTitle>
        <CardDescription className="text-caption">
          {linked
            ? "Visitors linked to this person. Each browser fingerprint is one visitor."
            : "Latest browser, OS and location seen for this visitor."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {visitors.length === 0 ? (
          <p className="text-body text-muted-foreground py-2">No visitors are linked right now.</p>
        ) : (
          <ul className="grid gap-3">
            {visitors.map((visitor) => {
              const device =
                formatDevice({
                  deviceType: visitor.deviceType,
                  browser: visitor.browser
                    ? [visitor.browser, visitor.browserVersion?.split(".")[0]]
                        .filter(Boolean)
                        .join(" ")
                    : null,
                  os: visitor.os,
                }) ?? "Unknown device";
              const place = [visitor.city, formatCountry(visitor.country)]
                .filter(Boolean)
                .join(", ");

              return (
                <li key={visitor.visitorId} className="grid min-w-0 gap-0.5">
                  <span className="text-body truncate">{device}</span>
                  <span className="text-caption text-muted-foreground flex min-w-0 flex-wrap gap-x-2">
                    <Link
                      to="/project/$projectSlug/people/visitors/$visitorId"
                      params={{ projectSlug: slug, visitorId: visitor.visitorId }}
                      className="hover:text-foreground font-mono"
                      title={visitor.visitorId}
                    >
                      {shortVisitorId(visitor.visitorId)}
                    </Link>
                    {place ? <span>{place}</span> : null}
                    <span>
                      last seen{" "}
                      <PersonTime
                        instant={visitor.lastSeen}
                        timeZone={timeZone}
                        relative
                        empty="never"
                      />
                    </span>
                    <span>
                      {formatFullCount(visitor.sessions)}{" "}
                      {visitor.sessions === 1 ? "session" : "sessions"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RankedCard({
  title,
  rows,
  empty,
  countLabel,
}: {
  title: string;
  rows: RankedValue[];
  empty: string;
  countLabel: string;
}) {
  const top = rows[0]?.count ?? 0;

  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-body text-muted-foreground py-2">{empty}</p>
        ) : (
          <>
            <div className="text-micro text-muted-foreground flex justify-between px-2 pb-1.5">
              <span>{title === "Top pages" ? "Page" : "Event"}</span>
              <span>{countLabel}</span>
            </div>
            <ol className="grid gap-0.5">
              {rows.map((row) => (
                <li
                  key={row.value}
                  className="relative flex h-8 items-center justify-between gap-3 overflow-hidden rounded-md px-2"
                >
                  <span
                    aria-hidden
                    className="absolute inset-y-0.5 left-0 rounded-md bg-[color-mix(in_oklab,#257de0_14%,transparent)] dark:bg-[color-mix(in_oklab,#338ced_22%,transparent)]"
                    style={{ width: `${top > 0 ? Math.max((row.count / top) * 100, 0.5) : 0}%` }}
                  />
                  <span className="text-body relative truncate" title={row.value}>
                    {row.value}
                  </span>
                  <span className="text-body relative shrink-0 tabular-nums">
                    {formatCount(row.count)}
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function initialsOf(label: string): string {
  const words = label
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/);
  return (words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : label.slice(0, 2)).toUpperCase();
}

function ProfileHeader({
  slug,
  subject,
  person,
  linked,
}: {
  slug: string;
  subject: ProfileSubject;
  person: ProfilePerson | null;
  linked: boolean;
}) {
  const status = person ? "Identified" : linked ? "Identified visitor" : "Anonymous";
  const title =
    person?.name ??
    person?.email ??
    person?.distinctId ??
    (subject.kind === "visitor" ? shortVisitorId(subject.visitorId) : "");
  const details = person
    ? [
        person.name ? person.email : null,
        title === person.distinctId ? null : person.distinctId,
      ].filter((value): value is string => Boolean(value))
    : subject.kind === "visitor"
      ? [subject.visitorId]
      : [];

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden
          className="bg-accent text-subtitle flex size-11 shrink-0 items-center justify-center rounded-full font-medium"
        >
          {person ? initialsOf(title) : "?"}
        </span>
        <div className="grid min-w-0 gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-title truncate font-medium" title={title}>
              {title}
            </h2>
            <Badge size="compact" color={person || linked ? "green" : "gray"} variant="dot">
              {status}
            </Badge>
          </div>
          {details.map((detail) => (
            <span
              key={detail}
              className={`text-caption text-muted-foreground truncate ${detail === person?.distinctId || subject.kind === "visitor" ? "font-mono" : ""}`}
              title={detail}
            >
              {detail}
            </span>
          ))}
        </div>
      </div>
      <Button asChild variant="secondary" size="compact">
        <Link
          to="/project/$projectSlug/activity"
          params={{ projectSlug: slug }}
          search={
            (subject.kind === "person"
              ? { person: subject.distinctId }
              : { visitor: subject.visitorId }) as never
          }
        >
          View in Activity
        </Link>
      </Button>
    </div>
  );
}

function NotFound({ slug, subject }: PersonProfileViewProps) {
  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>
          {subject.kind === "person" ? "Person not found" : "Visitor not found"}
        </CardTitle>
        <CardDescription>
          {subject.kind === "person"
            ? `No person with the distinct id “${subject.distinctId}” exists in this project. They may have been deleted, or identify() has not been called with this id yet.`
            : "No events from this visitor have been recorded in this project."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="secondary" size="compact">
          <Link to="/project/$projectSlug/people" params={{ projectSlug: slug }}>
            Back to people
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export function PersonProfileView({ slug, subject }: PersonProfileViewProps) {
  const timeZone = useViewerTimeZone();
  const navigate = useNavigate();
  const profile = useQuery({
    queryKey: ["people", slug, "profile", subject],
    queryFn: () => getPersonProfile({ data: { slug, subject } }),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE_REFRESH_MS,
  });
  const data = profile.data?.status === "found" ? profile.data : undefined;
  const linkedDistinctId = data?.linkedDistinctId ?? null;
  const anonymous = subject.kind === "visitor";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackToPeople slug={slug} anonymous={anonymous} />
      </div>

      {profile.isError ? (
        <Banner status="error">
          <BannerTitle>Could not load this profile</BannerTitle>
          <BannerDescription>{profile.error.message || "Something went wrong."}</BannerDescription>
          <BannerActions>
            <BannerAction onClick={() => void profile.refetch()}>Retry</BannerAction>
          </BannerActions>
        </Banner>
      ) : null}

      {profile.data?.status === "not_found" ? (
        <NotFound slug={slug} subject={subject} />
      ) : (
        <>
          <ProfileHeader
            slug={slug}
            subject={subject}
            person={data?.person ?? null}
            linked={linkedDistinctId !== null}
          />

          {linkedDistinctId ? (
            <Banner status="info">
              <BannerTitle>This visitor has been identified</BannerTitle>
              <BannerDescription>
                Its events belong to {linkedDistinctId}. The numbers below cover this device only.
              </BannerDescription>
              <BannerActions>
                <BannerAction
                  onClick={() =>
                    void navigate({
                      to: "/project/$projectSlug/people/$distinctId",
                      params: { projectSlug: slug, distinctId: linkedDistinctId },
                    })
                  }
                >
                  Open person
                </BannerAction>
              </BannerActions>
            </Banner>
          ) : null}

          <SummaryTiles summary={data?.summary} timeZone={timeZone} />

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <PersonSessions slug={slug} subject={subject} timeZone={timeZone} />
            <div className="grid gap-5">
              {data?.person ? <TraitsCard person={data.person} /> : null}
              {data ? (
                <>
                  <VisitorsCard
                    slug={slug}
                    visitors={data.visitors}
                    timeZone={timeZone}
                    linked={!anonymous}
                  />
                  <RankedCard
                    title="Top pages"
                    rows={data.tops.pages}
                    empty="No pageviews yet."
                    countLabel="Views"
                  />
                  <RankedCard
                    title="Top custom events"
                    rows={data.tops.events}
                    empty="No custom events yet."
                    countLabel="Count"
                  />
                </>
              ) : profile.isPending ? (
                <div className="bg-hover h-64 animate-pulse rounded-xl" aria-hidden />
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
