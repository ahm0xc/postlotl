import { and, eq } from "drizzle-orm";

import { db } from "../db";
import * as schema from "../db/schema";
import { type GeoDetails, parseCampaign, type UserAgentDetails } from "./enrich";
import { parseEventUrl, parseReferrer, sanitizeJson } from "./normalize";
import type {
  BaseInput,
  ErrorInput,
  EventInput,
  HeatmapInput,
  IdentifyInput,
  PageviewInput,
  PerformanceInput,
} from "./schemas";
import type { SpooledEvent, SpooledEventType } from "./spooled-event";

export type CollectMeta = {
  originHostname: string | null;
  userAgent: string;
  client: UserAgentDetails & GeoDetails;
  occurredAt: number;
  receivedAt: number;
};

const emptyFields = {
  distinctId: null,
  personId: null,
  name: null,
  data: null,
  lcp: null,
  inp: null,
  cls: null,
  fcp: null,
  ttfb: null,
  duration: null,
  errorName: null,
  errorMessage: null,
  errorStack: null,
  errorSource: null,
  errorLine: null,
  errorColumn: null,
  heatmapX: null,
  heatmapY: null,
  heatmapPageWidth: null,
  heatmapPageHeight: null,
  heatmapViewportWidth: null,
  heatmapViewportHeight: null,
  heatmapScrollPct: null,
  heatmapSelector: null,
} satisfies Partial<SpooledEvent>;

const buildEvent = (
  projectId: string,
  type: SpooledEventType,
  input: BaseInput,
  meta: CollectMeta,
  fields: Partial<SpooledEvent> = {},
): SpooledEvent => {
  const parts = parseEventUrl(input.url, meta.originHostname);
  const referrer = parseReferrer(input.referrer, meta.originHostname);

  return {
    ...emptyFields,
    id: crypto.randomUUID(),
    projectId,
    type,
    sessionId: input.sessionId,
    visitorId: input.visitorId,
    url: parts.url,
    hostname: parts.hostname || meta.originHostname || null,
    path: parts.path,
    query: parts.query,
    hash: parts.hash,
    referrerDomain: referrer?.domain ?? null,
    referrerPath: referrer?.path ?? null,
    title: input.title,
    screen: input.screen,
    language: input.language,
    timezone: input.timezone,
    ...meta.client,
    ...parseCampaign(parts.query),
    userAgent: meta.userAgent,
    occurredAt: meta.occurredAt,
    receivedAt: meta.receivedAt,
    ...fields,
  };
};

const spool = (events: SpooledEvent[]): void => {
  db.insert(schema.eventSpool)
    .values(events.map((payload) => ({ payload })))
    .run();
};

export const recordPageview = (projectId: string, input: PageviewInput, meta: CollectMeta) =>
  spool([buildEvent(projectId, "pageview", input, meta)]);

export const recordEvent = (projectId: string, input: EventInput, meta: CollectMeta) =>
  spool([
    buildEvent(projectId, "event", input, meta, {
      name: input.name,
      data: sanitizeJson(input.data) ?? null,
    }),
  ]);

export const recordPerformance = (projectId: string, input: PerformanceInput, meta: CollectMeta) =>
  spool([
    buildEvent(projectId, "performance", input, meta, {
      lcp: input.lcp ?? null,
      inp: input.inp ?? null,
      cls: input.cls ?? null,
      fcp: input.fcp ?? null,
      ttfb: input.ttfb ?? null,
      duration: input.duration,
    }),
  ]);

export const recordError = (projectId: string, input: ErrorInput, meta: CollectMeta) =>
  spool([
    buildEvent(projectId, "error", input, meta, {
      errorName: input.name,
      errorMessage: input.message,
      errorStack: input.stack ?? null,
      errorSource: input.source ?? null,
      errorLine: input.line ?? null,
      errorColumn: input.column ?? null,
    }),
  ]);

export const recordHeatmap = (projectId: string, input: HeatmapInput, meta: CollectMeta) =>
  spool(
    input.events.map((point) =>
      buildEvent(
        projectId,
        point.type === "click" ? "heatmap_click" : "heatmap_scroll",
        input,
        meta,
        point.type === "click"
          ? {
              heatmapX: point.x,
              heatmapY: point.y,
              heatmapPageWidth: point.pageWidth,
              heatmapPageHeight: point.pageHeight,
              heatmapViewportWidth: point.viewportWidth,
              heatmapViewportHeight: point.viewportHeight,
              heatmapSelector: point.selector ?? null,
            }
          : { heatmapScrollPct: point.scrollPct },
      ),
    ),
  );

export const recordIdentify = (projectId: string, input: IdentifyInput, meta: CollectMeta) => {
  const traits = sanitizeJson(input.traits) ?? null;
  const event = buildEvent(projectId, "identify", input, meta, {
    distinctId: input.distinctId,
    data: traits,
  });
  const seenAt = new Date(meta.occurredAt);

  db.transaction((tx) => {
    const existing = tx
      .select({
        id: schema.person.id,
        traits: schema.person.traits,
        firstSeenAt: schema.person.firstSeenAt,
        lastSeenAt: schema.person.lastSeenAt,
      })
      .from(schema.person)
      .where(
        and(eq(schema.person.projectId, projectId), eq(schema.person.distinctId, input.distinctId)),
      )
      .get();

    const personId = existing?.id ?? crypto.randomUUID();

    if (existing) {
      tx.update(schema.person)
        .set({
          traits: traits ? { ...existing.traits, ...traits } : existing.traits,
          firstSeenAt: seenAt < existing.firstSeenAt ? seenAt : existing.firstSeenAt,
          lastSeenAt: seenAt > existing.lastSeenAt ? seenAt : existing.lastSeenAt,
        })
        .where(eq(schema.person.id, personId))
        .run();
    } else {
      tx.insert(schema.person)
        .values({
          id: personId,
          projectId,
          distinctId: input.distinctId,
          traits,
          firstSeenAt: seenAt,
          lastSeenAt: seenAt,
        })
        .run();
    }

    tx.insert(schema.personVisitor)
      .values({ projectId, visitorId: input.visitorId, personId, linkedAt: seenAt })
      .onConflictDoUpdate({
        target: [schema.personVisitor.projectId, schema.personVisitor.visitorId],
        set: { personId, linkedAt: seenAt },
      })
      .run();

    tx.insert(schema.eventSpool)
      .values({ payload: { ...event, personId } })
      .run();
  });
};
