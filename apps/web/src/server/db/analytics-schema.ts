import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { project } from "./app-schema";

export const analyticsEventType = pgEnum("analytics_event_type", [
  "pageview",
  "event",
  "identify",
  "performance",
  "error",
]);

export const heatmapEventType = pgEnum("heatmap_event_type", ["click", "scroll"]);

export const projectDomain = pgTable(
  "project_domain",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    pattern: text("pattern").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("project_domain_project_pattern_uidx").on(table.projectId, table.pattern),
    index("project_domain_projectId_idx").on(table.projectId),
  ],
);

export const analyticsIdentity = pgTable(
  "analytics_identity",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    distinctId: text("distinct_id").notNull(),
    traits: jsonb("traits").$type<Record<string, unknown>>(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("analytics_identity_project_distinct_uidx").on(table.projectId, table.distinctId),
    index("analytics_identity_project_lastSeen_idx").on(table.projectId, table.lastSeenAt),
  ],
);

export const analyticsSession = pgTable(
  "analytics_session",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    visitorId: text("visitor_id").notNull(),
    identityId: text("identity_id").references(() => analyticsIdentity.id, {
      onDelete: "set null",
    }),
    entryUrl: text("entry_url"),
    referrerDomain: text("referrer_domain"),
    pageviews: integer("pageviews").default(0).notNull(),
    events: integer("events").default(0).notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("analytics_session_project_session_uidx").on(table.projectId, table.sessionId),
    index("analytics_session_project_lastSeen_idx").on(table.projectId, table.lastSeenAt),
    index("analytics_session_project_visitor_idx").on(table.projectId, table.visitorId),
  ],
);

export const analyticsEvent = pgTable(
  "analytics_event",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    type: analyticsEventType("type").notNull(),
    sessionId: text("session_id").notNull(),
    visitorId: text("visitor_id").notNull(),
    identityId: text("identity_id").references(() => analyticsIdentity.id, {
      onDelete: "set null",
    }),
    name: text("name"),
    url: text("url").notNull(),
    path: text("path").notNull(),
    query: text("query"),
    hash: text("hash"),
    hostname: text("hostname"),
    referrerDomain: text("referrer_domain"),
    referrerPath: text("referrer_path"),
    title: text("title"),
    screen: text("screen"),
    language: text("language"),
    timezone: text("timezone"),
    data: jsonb("data").$type<Record<string, unknown>>(),
    lcp: doublePrecision("lcp"),
    inp: doublePrecision("inp"),
    cls: doublePrecision("cls"),
    fcp: doublePrecision("fcp"),
    ttfb: doublePrecision("ttfb"),
    duration: integer("duration"),
    errorName: text("error_name"),
    errorMessage: text("error_message"),
    errorStack: text("error_stack"),
    errorSource: text("error_source"),
    errorLine: integer("error_line"),
    errorColumn: integer("error_column"),
    userAgent: text("user_agent"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("analytics_event_project_occurred_idx").on(table.projectId, table.occurredAt),
    index("analytics_event_project_session_idx").on(table.projectId, table.sessionId),
    index("analytics_event_project_visitor_idx").on(table.projectId, table.visitorId),
    index("analytics_event_project_type_occurred_idx").on(
      table.projectId,
      table.type,
      table.occurredAt,
    ),
    index("analytics_event_project_path_idx").on(table.projectId, table.path),
  ],
);

export const heatmapPoint = pgTable(
  "heatmap_point",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    visitorId: text("visitor_id").notNull(),
    path: text("path").notNull(),
    type: heatmapEventType("type").notNull(),
    x: integer("x"),
    y: integer("y"),
    pageWidth: integer("page_width"),
    pageHeight: integer("page_height"),
    viewportWidth: integer("viewport_width"),
    viewportHeight: integer("viewport_height"),
    scrollPct: integer("scroll_pct"),
    selector: text("selector"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("heatmap_point_project_path_occurred_idx").on(
      table.projectId,
      table.path,
      table.occurredAt,
    ),
    index("heatmap_point_project_type_occurred_idx").on(
      table.projectId,
      table.type,
      table.occurredAt,
    ),
  ],
);
