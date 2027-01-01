import { CaretRight, Funnel } from "@phosphor-icons/react/dist/ssr";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import { formatFilterValue } from "~/components/analytics/filter-labels";
import type { ActivityEvent } from "~/server/analytics/activity-query";

import type { ActivitySearch } from "./activity-search";
import {
  contextParts,
  eventTypeColors,
  eventTypeLabels,
  flattenData,
  formatExactTime,
  formatMilliseconds,
  formatRelativeTime,
  formatVital,
  personLabel,
  summarizeEvent,
  type VitalKey,
  vitalLabels,
} from "./event-format";

type EventRowProps = {
  event: ActivityEvent;
  projectSlug: string;
  timeZone: string;
  now: number;
  expanded: boolean;
  onToggle: () => void;
};

export function EventRow({ event, projectSlug, timeZone, now, expanded, onToggle }: EventRowProps) {
  const summary = summarizeEvent(event);
  const person = personLabel(event);
  const context = contextParts(event);
  const detailId = `event-detail-${event.id}`;

  return (
    <li className="border-border border-b last:border-b-0">
      <div className="hover:bg-hover relative grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-3 py-2 transition-colors duration-80 md:grid-cols-[5.5rem_7.5rem_minmax(0,1fr)_minmax(0,11rem)_minmax(0,13rem)_1rem]">
        <div className="text-caption text-muted-foreground col-start-1 row-start-1 flex items-center gap-2 tabular-nums md:contents">
          <Tooltip content={formatExactTime(event.occurredAt, timeZone)} side="top">
            <time
              dateTime={new Date(event.occurredAt).toISOString()}
              className="relative z-10 shrink-0 whitespace-nowrap"
            >
              {formatRelativeTime(event.occurredAt, now)}
            </time>
          </Tooltip>
          <span className="shrink-0 md:order-none">
            <Badge variant="ghost" size="compact" color={eventTypeColors[event.type]}>
              {eventTypeLabels[event.type]}
            </Badge>
          </span>
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={onToggle}
          className="focus-visible:ring-ring col-span-2 col-start-1 row-start-2 flex min-w-0 cursor-pointer flex-col text-left after:absolute after:inset-0 focus-visible:outline-none md:col-span-1 md:col-start-3 md:row-start-1"
        >
          <span className="text-body truncate" title={summary.primary}>
            {summary.primary}
          </span>
          {summary.secondary ? (
            <span className="text-caption text-muted-foreground truncate" title={summary.secondary}>
              {summary.secondary}
            </span>
          ) : null}
        </button>

        <span
          className={`text-caption col-start-1 row-start-3 truncate md:col-start-4 md:row-start-1 ${person.identified ? "" : "text-muted-foreground font-mono"}`}
          title={person.identified ? person.label : `Anonymous visitor ${event.visitorId}`}
        >
          {person.label}
        </span>

        <span
          className="text-caption text-muted-foreground col-start-2 row-start-3 truncate text-right md:col-start-5 md:row-start-1 md:text-left"
          title={context.join(" · ")}
        >
          {context.join(" · ")}
        </span>

        <CaretRight
          aria-hidden
          size={14}
          className={`text-muted-foreground col-start-2 row-start-1 justify-self-end transition-transform duration-150 md:col-start-6 ${expanded ? "rotate-90" : ""}`}
        />
      </div>

      {expanded ? (
        <div id={detailId}>
          <EventDetail event={event} projectSlug={projectSlug} timeZone={timeZone} />
        </div>
      ) : null}
    </li>
  );
}

type DetailField = [label: string, value: ReactNode];

const present = (fields: [string, ReactNode | null | undefined | false][]): DetailField[] =>
  fields.filter((field): field is DetailField => {
    const value = field[1];
    return value !== null && value !== undefined && value !== false && value !== "";
  });

const vitalKeys: VitalKey[] = ["lcp", "inp", "cls", "fcp", "ttfb"];

function EventDetail({
  event,
  projectSlug,
  timeZone,
}: {
  event: ActivityEvent;
  projectSlug: string;
  timeZone: string;
}) {
  const filterLink = (label: string, search: Partial<ActivitySearch>) => (
    <Link
      to="/project/$projectSlug/activity"
      params={{ projectSlug }}
      search={(previous: ActivitySearch) => ({ ...previous, ...search })}
      className="text-caption text-muted-foreground hover:text-foreground inline-flex items-center gap-1 underline-offset-2 hover:underline"
    >
      <Funnel size={12} aria-hidden />
      {label}
    </Link>
  );

  const identity = present([
    ["Event ID", <Mono key="id">{event.id}</Mono>],
    ["Occurred", formatExactTime(event.occurredAt, timeZone)],
    ["Received", formatExactTime(event.receivedAt, timeZone)],
    event.type === "event" && event.name ? ["Event name", event.name] : ["", null],
    [
      "Person",
      event.personDistinctId ? (
        <span className="flex flex-wrap items-center gap-x-3">
          <span className="break-all">{event.personDistinctId}</span>
          {filterLink("Only this person", { person: event.personDistinctId, visitor: undefined })}
        </span>
      ) : (
        "Anonymous"
      ),
    ],
    event.eventDistinctId && event.eventDistinctId !== event.personDistinctId
      ? ["Identified as (at the time)", event.eventDistinctId]
      : ["", null],
    [
      "Visitor",
      <span key="visitor" className="flex flex-wrap items-center gap-x-3">
        <Mono>{event.visitorId}</Mono>
        {filterLink("Only this visitor", { visitor: event.visitorId, person: undefined })}
      </span>,
    ],
    [
      "Session",
      <span key="session" className="flex flex-wrap items-center gap-x-3">
        <Mono>{event.sessionId}</Mono>
        {filterLink("Only this session", { session: event.sessionId })}
      </span>,
    ],
  ]);

  const page = present([
    [
      "URL",
      <span key="url" className="break-all">
        {event.url}
      </span>,
    ],
    ["Host", event.hostname],
    ["Path", event.path],
    ["Query", event.query ? <Mono key="query">{event.query}</Mono> : null],
    ["Hash", event.hash ? <Mono key="hash">{event.hash}</Mono> : null],
    ["Title", event.title],
    [
      "Referrer",
      event.referrerDomain || event.referrerPath
        ? `${event.referrerDomain ?? ""}${event.referrerPath ?? ""}`
        : null,
    ],
  ]);

  const campaign = present([
    ["UTM source", event.utmSource],
    ["UTM medium", event.utmMedium],
    ["UTM campaign", event.utmCampaign],
    ["UTM term", event.utmTerm],
    ["UTM content", event.utmContent],
    ["Click ID", event.clickId ? `${event.clickIdType ?? "id"}: ${event.clickId}` : null],
  ]);

  const device = present([
    ["Browser", [event.browser, event.browserVersion].filter(Boolean).join(" ")],
    ["OS", event.os],
    ["Device", event.deviceType ? formatFilterValue("device_type", event.deviceType) : null],
    ["Screen", event.screen],
    ["Language", event.language],
    ["Visitor time zone", event.timezone],
    ["Location", [event.city, event.region, event.country].filter(Boolean).join(", ")],
  ]);

  const vitals = present([
    ...vitalKeys.map((key): [string, string | null] => [
      vitalLabels[key],
      event[key] === null ? null : formatVital(key, event[key]),
    ]),
    ["Route duration", event.duration === null ? null : formatMilliseconds(event.duration)],
  ]);

  const heatmap = present([
    ["Position", event.heatmapX !== null ? `${event.heatmapX}, ${event.heatmapY ?? "?"}` : null],
    [
      "Selector",
      event.heatmapSelector ? <Mono key="selector">{event.heatmapSelector}</Mono> : null,
    ],
    ["Scroll depth", event.heatmapScrollPct !== null ? `${event.heatmapScrollPct}%` : null],
  ]);

  const error = present([
    ["Name", event.errorName],
    ["Message", event.errorMessage],
    [
      "Source",
      event.errorSource
        ? `${event.errorSource}${event.errorLine !== null ? `:${event.errorLine}` : ""}${event.errorColumn !== null ? `:${event.errorColumn}` : ""}`
        : null,
    ],
  ]);

  const properties: DetailField[] = event.data
    ? flattenData(event.data).map(([key, value]) => [key, value])
    : [];

  return (
    <div className="bg-surface-1 border-border grid gap-5 border-t px-3 py-4 md:px-4 lg:grid-cols-2">
      <DetailSection title="Event" fields={identity} />
      {event.type === "error" ? (
        <DetailSection title="Error" fields={error}>
          {event.errorStack ? (
            <pre className="text-micro bg-background border-border mt-2 max-h-64 overflow-auto rounded-md border p-2 font-mono whitespace-pre">
              {event.errorStack}
            </pre>
          ) : null}
        </DetailSection>
      ) : null}
      {properties.length > 0 ? (
        <DetailSection
          title={event.type === "identify" ? "Traits" : "Properties"}
          fields={properties}
          mono
        />
      ) : null}
      {vitals.length > 0 ? <DetailSection title="Web vitals" fields={vitals} /> : null}
      {heatmap.length > 0 ? <DetailSection title="Heatmap" fields={heatmap} /> : null}
      <DetailSection title="Page" fields={page}>
        <div className="mt-1">{filterLink("Only this path", { path: event.path })}</div>
      </DetailSection>
      {campaign.length > 0 ? <DetailSection title="Campaign" fields={campaign} /> : null}
      <DetailSection title="Device and location" fields={device} />
      <DetailSection
        title="User agent"
        fields={[["", <Mono key="ua">{event.userAgent || "–"}</Mono>]]}
      />
    </div>
  );
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[0.92em] break-all">{children}</span>;
}

function DetailSection({
  title,
  fields,
  mono = false,
  children,
}: {
  title: string;
  fields: DetailField[];
  mono?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <h3 className="text-caption text-muted-foreground mb-1.5 font-medium">{title}</h3>
      <dl className="grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">
        {fields.map(([label, value], index) => (
          <div key={`${label}-${index}`} className="contents">
            {label ? (
              <dt
                className={`text-caption text-muted-foreground ${mono ? "font-mono break-all" : ""}`}
              >
                {label}
              </dt>
            ) : null}
            <dd className={`text-caption min-w-0 break-words ${label ? "" : "col-span-2"}`}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}
