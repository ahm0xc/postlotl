import { sql } from "drizzle-orm";

import { db } from "../db";
import * as schema from "../db/schema";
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

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type CollectMeta = {
  originHostname: string | null;
  userAgent: string;
  occurredAt: Date;
};

const upsertSession = async (
  tx: Transaction,
  args: {
    projectId: string;
    sessionId: string;
    visitorId: string;
    identityId?: string;
    occurredAt: Date;
    entryUrl: string;
    referrerDomain: string | null;
    pageviews: number;
    events: number;
  },
): Promise<void> => {
  const occurredAt = args.occurredAt.toISOString();

  await tx
    .insert(schema.analyticsSession)
    .values({
      projectId: args.projectId,
      sessionId: args.sessionId,
      visitorId: args.visitorId,
      identityId: args.identityId ?? null,
      entryUrl: args.entryUrl,
      referrerDomain: args.referrerDomain,
      pageviews: args.pageviews,
      events: args.events,
      firstSeenAt: args.occurredAt,
      lastSeenAt: args.occurredAt,
    })
    .onConflictDoUpdate({
      target: [schema.analyticsSession.projectId, schema.analyticsSession.sessionId],
      set: {
        visitorId: args.visitorId,
        lastSeenAt: sql`greatest(${schema.analyticsSession.lastSeenAt}, ${occurredAt}::timestamptz)`,
        pageviews: sql`${schema.analyticsSession.pageviews} + ${args.pageviews}`,
        events: sql`${schema.analyticsSession.events} + ${args.events}`,
        ...(args.identityId ? { identityId: args.identityId } : {}),
      },
    });
};

const baseEventValues = (
  projectId: string,
  type: (typeof schema.analyticsEventType.enumValues)[number],
  input: BaseInput,
  meta: CollectMeta,
): typeof schema.analyticsEvent.$inferInsert => {
  const parts = parseEventUrl(input.url, meta.originHostname);
  const referrer = parseReferrer(input.referrer, meta.originHostname);

  return {
    projectId,
    type,
    sessionId: input.sessionId,
    visitorId: input.visitorId,
    url: parts.url,
    path: parts.path,
    query: parts.query,
    hash: parts.hash,
    hostname: parts.hostname || meta.originHostname || null,
    referrerPath: referrer?.path ?? null,
    referrerDomain: referrer?.domain ?? null,
    title: input.title,
    screen: input.screen,
    language: input.language,
    timezone: input.timezone,
    userAgent: meta.userAgent,
    occurredAt: meta.occurredAt,
  };
};

const sessionArgs = (
  projectId: string,
  input: BaseInput,
  meta: CollectMeta,
  pageviews: number,
  events: number,
  identityId?: string,
) => {
  const parts = parseEventUrl(input.url, meta.originHostname);
  const referrer = parseReferrer(input.referrer, meta.originHostname);

  return {
    projectId,
    sessionId: input.sessionId,
    visitorId: input.visitorId,
    identityId,
    occurredAt: meta.occurredAt,
    entryUrl: parts.url,
    referrerDomain: referrer?.domain ?? null,
    pageviews,
    events,
  };
};

export const recordPageview = async (
  projectId: string,
  input: PageviewInput,
  meta: CollectMeta,
): Promise<void> => {
  await db.transaction(async (tx) => {
    await upsertSession(tx, sessionArgs(projectId, input, meta, 1, 0));
    await tx
      .insert(schema.analyticsEvent)
      .values(baseEventValues(projectId, "pageview", input, meta));
  });
};

export const recordEvent = async (
  projectId: string,
  input: EventInput,
  meta: CollectMeta,
): Promise<void> => {
  await db.transaction(async (tx) => {
    await upsertSession(tx, sessionArgs(projectId, input, meta, 0, 1));
    await tx.insert(schema.analyticsEvent).values({
      ...baseEventValues(projectId, "event", input, meta),
      name: input.name,
      data: sanitizeJson(input.data) ?? null,
    });
  });
};

export const recordPerformance = async (
  projectId: string,
  input: PerformanceInput,
  meta: CollectMeta,
): Promise<void> => {
  await db.transaction(async (tx) => {
    await upsertSession(tx, sessionArgs(projectId, input, meta, 0, 1));
    await tx.insert(schema.analyticsEvent).values({
      ...baseEventValues(projectId, "performance", input, meta),
      lcp: input.lcp ?? null,
      inp: input.inp ?? null,
      cls: input.cls ?? null,
      fcp: input.fcp ?? null,
      ttfb: input.ttfb ?? null,
      duration: input.duration,
    });
  });
};

export const recordError = async (
  projectId: string,
  input: ErrorInput,
  meta: CollectMeta,
): Promise<void> => {
  await db.transaction(async (tx) => {
    await upsertSession(tx, sessionArgs(projectId, input, meta, 0, 1));
    await tx.insert(schema.analyticsEvent).values({
      ...baseEventValues(projectId, "error", input, meta),
      errorName: input.name,
      errorMessage: input.message,
      errorStack: input.stack ?? null,
      errorSource: input.source ?? null,
      errorLine: input.line ?? null,
      errorColumn: input.column ?? null,
    });
  });
};

export const recordIdentify = async (
  projectId: string,
  input: IdentifyInput,
  meta: CollectMeta,
): Promise<void> => {
  const traits = sanitizeJson(input.traits);

  await db.transaction(async (tx) => {
    const [identity] = await tx
      .insert(schema.analyticsIdentity)
      .values({
        projectId,
        distinctId: input.distinctId,
        traits: traits ?? null,
        firstSeenAt: meta.occurredAt,
        lastSeenAt: meta.occurredAt,
      })
      .onConflictDoUpdate({
        target: [schema.analyticsIdentity.projectId, schema.analyticsIdentity.distinctId],
        set: {
          lastSeenAt: sql`greatest(${schema.analyticsIdentity.lastSeenAt}, ${meta.occurredAt.toISOString()}::timestamptz)`,
          ...(traits
            ? {
                traits: sql`coalesce(${schema.analyticsIdentity.traits}, '{}'::jsonb) || ${JSON.stringify(traits)}::jsonb`,
              }
            : {}),
        },
      })
      .returning({ id: schema.analyticsIdentity.id });

    await upsertSession(tx, sessionArgs(projectId, input, meta, 0, 1, identity?.id));

    await tx.insert(schema.analyticsEvent).values({
      ...baseEventValues(projectId, "identify", input, meta),
      identityId: identity?.id ?? null,
      data: traits ?? null,
    });
  });
};

export const recordHeatmap = async (
  projectId: string,
  input: HeatmapInput,
  meta: CollectMeta,
): Promise<void> => {
  const parts = parseEventUrl(input.url, meta.originHostname);

  await db.transaction(async (tx) => {
    await upsertSession(tx, sessionArgs(projectId, input, meta, 0, 1));

    await tx.insert(schema.heatmapPoint).values(
      input.events.map((event) => ({
        projectId,
        sessionId: input.sessionId,
        visitorId: input.visitorId,
        path: parts.path,
        type: event.type,
        x: event.type === "click" ? event.x : null,
        y: event.type === "click" ? event.y : null,
        pageWidth: event.type === "click" ? event.pageWidth : null,
        pageHeight: event.type === "click" ? event.pageHeight : null,
        viewportWidth: event.type === "click" ? event.viewportWidth : null,
        viewportHeight: event.type === "click" ? event.viewportHeight : null,
        scrollPct: event.type === "scroll" ? event.scrollPct : null,
        selector: event.type === "click" ? (event.selector ?? null) : null,
        occurredAt: meta.occurredAt,
      })),
    );
  });
};
