import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { SpooledEvent } from "../ingest/spooled-event";
import { project } from "./app-schema";
import { createdAtColumn, timestampMs } from "./columns";

export const projectDomain = sqliteTable(
  "project_domain",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    pattern: text("pattern").notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("project_domain_project_pattern_uidx").on(table.projectId, table.pattern),
    index("project_domain_projectId_idx").on(table.projectId),
  ],
);

export const person = sqliteTable(
  "person",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    distinctId: text("distinct_id").notNull(),
    traits: text("traits", { mode: "json" }).$type<Record<string, unknown>>(),
    firstSeenAt: timestampMs("first_seen_at").notNull(),
    lastSeenAt: timestampMs("last_seen_at").notNull(),
  },
  (table) => [
    uniqueIndex("person_project_distinct_uidx").on(table.projectId, table.distinctId),
    index("person_project_lastSeen_idx").on(table.projectId, table.lastSeenAt),
  ],
);

export const personVisitor = sqliteTable(
  "person_visitor",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    visitorId: text("visitor_id").notNull(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    linkedAt: timestampMs("linked_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.visitorId] }),
    index("person_visitor_personId_idx").on(table.personId),
  ],
);

export const eventSpool = sqliteTable("event_spool", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  payload: text("payload", { mode: "json" }).$type<SpooledEvent>().notNull(),
  createdAt: createdAtColumn(),
});
