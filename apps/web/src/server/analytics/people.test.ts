import { type DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applySqliteMigrations } from "../db/migrate";
import { relations } from "../db/relations";
import { person, project } from "../db/schema";
import { applyDuckDbMigrations } from "../duckdb/migrations";
import { duckDbOptions } from "../duckdb/options";
import { upsertPersonVisitorLinks } from "../duckdb/person-visitor";
import { listAnonymousVisitors, listIdentifiedPeople } from "./people-list";
import { loadPersonProfile, loadProfileSessions } from "./people-profile";
import { querySessionEvents } from "./people-queries";
import { createPeopleStore, type PeopleStore } from "./people-store";
import type { AnalyticsRunner } from "./sql";

type SeedEvent = {
  visitor: string;
  session: string;
  at: string;
  type?: string;
  path?: string;
  name?: string;
  referrer?: string;
  country?: string;
  device?: string;
  browser?: string;
  project?: string;
};

const events: SeedEvent[] = [
  {
    visitor: "v1",
    session: "s1",
    at: "2026-06-10T09:00:00Z",
    path: "/",
    referrer: "google.com",
    country: "DE",
    device: "desktop",
    browser: "Chrome",
  },
  {
    visitor: "v1",
    session: "s1",
    at: "2026-06-10T09:01:00Z",
    path: "/pricing",
    country: "DE",
    device: "desktop",
    browser: "Chrome",
  },
  { visitor: "v1", session: "s1", at: "2026-06-10T09:02:00Z", type: "identify", path: "/pricing" },
  {
    visitor: "v1",
    session: "s1",
    at: "2026-06-10T09:03:00Z",
    type: "event",
    name: "signup",
    path: "/pricing",
  },
  {
    visitor: "v1",
    session: "s2",
    at: "2026-06-11T10:00:00Z",
    path: "/app",
    country: "DE",
    device: "desktop",
    browser: "Chrome",
  },
  { visitor: "v1", session: "s2", at: "2026-06-11T10:05:00Z", type: "error", path: "/app" },
  {
    visitor: "v2",
    session: "s3",
    at: "2026-06-12T08:00:00Z",
    path: "/app",
    country: "US",
    device: "mobile",
    browser: "Safari",
  },
  { visitor: "v2", session: "s3", at: "2026-06-12T08:01:00Z", type: "identify", path: "/app" },
  {
    visitor: "v2",
    session: "s3",
    at: "2026-06-12T08:02:00Z",
    type: "event",
    name: "upgrade",
    path: "/app",
  },
  { visitor: "v3", session: "s4", at: "2026-06-10T12:00:00Z", path: "/", country: "FR" },
  { visitor: "v3", session: "s4", at: "2026-06-10T12:01:00Z", type: "identify", path: "/" },
  { visitor: "v3", session: "s4", at: "2026-06-10T12:02:00Z", path: "/docs", country: "FR" },
  { visitor: "v3", session: "s5", at: "2026-06-13T09:00:00Z", path: "/", country: "FR" },
  { visitor: "v3", session: "s5", at: "2026-06-13T09:01:00Z", type: "identify", path: "/" },
  { visitor: "v4", session: "s6", at: "2026-06-09T10:00:00Z", path: "/" },
  { visitor: "v4", session: "s6", at: "2026-06-09T10:01:00Z", path: "/blog" },
  { visitor: "v5", session: "s7", at: "2026-06-14T10:00:00Z", path: "/" },
  { visitor: "v7", session: "s8", at: "2026-06-12T12:00:00Z", path: "/" },
  { visitor: "v1", session: "s9", at: "2026-06-15T10:00:00Z", path: "/", project: "p2" },
  { visitor: "v8", session: "s10", at: "2026-06-15T10:00:00Z", path: "/", project: "p2" },
];

const ms = (iso: string) => Date.parse(iso);

let instance: DuckDBInstance;
let connection: DuckDBConnection;
let sqlite: Database.Database;
let store: PeopleStore;

const run: AnalyticsRunner = async (sql, params) => {
  const reader = await connection.runAndReadAll(sql, params);
  return reader.getRowObjectsJS() as never;
};

const link = (visitorId: string, distinctId: string, at: string, projectId = "p1") => ({
  projectId,
  visitorId,
  distinctId,
  personId: null,
  linkedAt: ms(at),
});

beforeAll(async () => {
  instance = await DuckDBInstance.create(":memory:", duckDbOptions);
  connection = await instance.connect();
  await applyDuckDbMigrations(connection);

  for (const event of events) {
    await connection.run(
      `INSERT INTO events (id, project_id, type, occurred_at, received_at, session_id, visitor_id,
        name, url, path, referrer_domain, title, screen, language, timezone, country, device_type,
        browser, user_agent)
       VALUES (uuid(), $project, $type, $at::TIMESTAMPTZ, $at::TIMESTAMPTZ, $session, $visitor,
        $name, 'https://example.com' || $path, $path, $referrer, '', '', '', '', $country, $device,
        $browser, '')`,
      {
        project: event.project ?? "p1",
        type: event.type ?? "pageview",
        at: event.at,
        session: event.session,
        visitor: event.visitor,
        name: event.name ?? null,
        path: event.path ?? "/",
        referrer: event.referrer ?? null,
        country: event.country ?? null,
        device: event.device ?? null,
        browser: event.browser ?? null,
      },
    );
  }

  await upsertPersonVisitorLinks(connection, [
    link("v1", "alice", "2026-06-10T09:02:00Z"),
    link("v2", "alice", "2026-06-12T08:01:00Z"),
    link("v3", "bob", "2026-06-10T12:01:00Z"),
    link("v7", "deleted_user", "2026-06-12T12:00:00Z"),
    link("v8", "alice", "2026-06-15T10:00:00Z", "p2"),
  ]);
  await upsertPersonVisitorLinks(connection, [link("v3", "carol", "2026-06-13T09:01:00Z")]);

  sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle({ client: sqlite, relations });
  applySqliteMigrations(db);
  db.insert(project)
    .values([
      { id: "p1", name: "One", slug: "one" },
      { id: "p2", name: "Two", slug: "two" },
    ])
    .run();

  const seen = new Date(ms("2026-06-10T00:00:00Z"));
  db.insert(person)
    .values([
      {
        projectId: "p1",
        distinctId: "alice",
        traits: { name: "Alice Liddell", email: "alice@example.com" },
        firstSeenAt: seen,
        lastSeenAt: seen,
      },
      {
        projectId: "p1",
        distinctId: "bob",
        traits: { email: "bob@example.com" },
        firstSeenAt: seen,
        lastSeenAt: seen,
      },
      {
        projectId: "p1",
        distinctId: "carol",
        traits: { first_name: "Carol", plan: "pro", seats: 12 },
        firstSeenAt: seen,
        lastSeenAt: seen,
      },
      {
        projectId: "p1",
        distinctId: "dave",
        traits: { company: "Acme" },
        firstSeenAt: seen,
        lastSeenAt: seen,
      },
      { projectId: "p2", distinctId: "alice", traits: null, firstSeenAt: seen, lastSeenAt: seen },
    ])
    .run();
  store = createPeopleStore(db);
});

afterAll(() => {
  connection.closeSync();
  instance.closeSync();
  sqlite.close();
});

const listIds = async (sort: "last_seen" | "first_seen" | "events", search?: string) =>
  (await listIdentifiedPeople(run, store, { projectId: "p1", sort, search })).rows.map(
    (row) => row.distinctId,
  );

describe("listIdentifiedPeople", () => {
  it("attributes events sent before identify and aggregates every device of a person", async () => {
    const page = await listIdentifiedPeople(run, store, { projectId: "p1", sort: "last_seen" });
    const alice = page.rows.find((row) => row.distinctId === "alice");

    expect(page.total).toBe(4);
    expect(alice).toMatchObject({
      name: "Alice Liddell",
      email: "alice@example.com",
      firstSeen: ms("2026-06-10T09:00:00Z"),
      lastSeen: ms("2026-06-12T08:02:00Z"),
      sessions: 3,
      pageviews: 4,
      events: 6,
      country: "US",
      deviceType: "mobile",
      browser: "Safari",
    });
  });

  it("moves a re-identified visitor's whole history to the new person", async () => {
    const page = await listIdentifiedPeople(run, store, { projectId: "p1", sort: "last_seen" });
    const carol = page.rows.find((row) => row.distinctId === "carol");
    const bob = page.rows.find((row) => row.distinctId === "bob");

    expect(carol).toMatchObject({
      name: "Carol",
      firstSeen: ms("2026-06-10T12:00:00Z"),
      lastSeen: ms("2026-06-13T09:01:00Z"),
      sessions: 2,
      pageviews: 3,
    });
    expect(bob).toMatchObject({ sessions: 0, pageviews: 0, lastSeen: null });
  });

  it("sorts by activity, then lists people without activity, and skips deleted people", async () => {
    expect(await listIds("last_seen")).toEqual(["carol", "alice", "bob", "dave"]);
    expect(await listIds("first_seen")).toEqual(["carol", "alice", "bob", "dave"]);
    expect(await listIds("events")).toEqual(["alice", "carol", "bob", "dave"]);
  });

  it("searches distinct ids and trait values but not trait keys", async () => {
    expect(await listIds("last_seen", "EXAMPLE.com")).toEqual(["alice", "bob"]);
    expect(await listIds("last_seen", "acme")).toEqual(["dave"]);
    expect(await listIds("last_seen", "ali")).toEqual(["alice"]);
    expect(await listIds("last_seen", "12")).toEqual(["carol"]);
    expect(await listIds("last_seen", "email")).toEqual([]);

    const page = await listIdentifiedPeople(run, store, {
      projectId: "p1",
      sort: "last_seen",
      search: "example",
    });
    expect(page.total).toBe(2);
  });

  it("pages through every person exactly once with a keyset cursor", async () => {
    for (const sort of ["last_seen", "first_seen", "events"] as const) {
      const seen: string[] = [];
      let cursor: string | undefined;

      for (let guard = 0; guard < 10; guard += 1) {
        const page = await listIdentifiedPeople(run, store, {
          projectId: "p1",
          sort,
          cursor,
          limit: 1,
        });
        seen.push(...page.rows.map((row) => row.distinctId));

        if (!page.nextCursor) {
          break;
        }

        cursor = page.nextCursor;
      }

      expect(seen).toEqual(await listIds(sort));
    }
  });

  it("ignores a cursor made for another sort", async () => {
    const first = await listIdentifiedPeople(run, store, {
      projectId: "p1",
      sort: "last_seen",
      limit: 1,
    });
    const other = await listIdentifiedPeople(run, store, {
      projectId: "p1",
      sort: "events",
      cursor: first.nextCursor ?? undefined,
      limit: 1,
    });

    expect(other.rows.map((row) => row.distinctId)).toEqual(["alice"]);
  });
});

describe("listAnonymousVisitors", () => {
  it("excludes every visitor that is linked to a person", async () => {
    const page = await listAnonymousVisitors(run, { projectId: "p1", sort: "last_seen" });

    expect(page.total).toBe(2);
    expect(page.rows.map((row) => row.visitorId)).toEqual(["v5", "v4"]);
    expect(page.rows[1]).toMatchObject({ sessions: 1, pageviews: 2 });
  });

  it("searches by visitor id and pages stably", async () => {
    const search = await listAnonymousVisitors(run, {
      projectId: "p1",
      sort: "last_seen",
      search: "V4",
    });
    expect(search.rows.map((row) => row.visitorId)).toEqual(["v4"]);
    expect(search.total).toBe(1);

    const first = await listAnonymousVisitors(run, { projectId: "p1", sort: "events", limit: 1 });
    const second = await listAnonymousVisitors(run, {
      projectId: "p1",
      sort: "events",
      limit: 1,
      cursor: first.nextCursor ?? undefined,
    });

    expect([...first.rows, ...second.rows].map((row) => row.visitorId)).toEqual(["v4", "v5"]);
    expect(second.nextCursor).toBeNull();
  });
});

describe("person profile", () => {
  it("summarises a multi-device person including their anonymous history", async () => {
    const profile = await loadPersonProfile(run, store, "p1", {
      kind: "person",
      distinctId: "alice",
    });

    if (profile.status !== "found") {
      throw new Error("expected a profile");
    }

    expect(profile.person).toMatchObject({
      distinctId: "alice",
      name: "Alice Liddell",
      traits: [
        { key: "email", value: "alice@example.com", kind: "text" },
        { key: "name", value: "Alice Liddell", kind: "text" },
      ],
    });
    expect(profile.summary).toEqual({
      firstSeen: ms("2026-06-10T09:00:00Z"),
      lastSeen: ms("2026-06-12T08:02:00Z"),
      sessions: 3,
      pageviews: 4,
      customEvents: 2,
      errors: 1,
      totalEvents: 9,
    });
    expect(profile.visitors.map((visitor) => [visitor.visitorId, visitor.deviceType])).toEqual([
      ["v2", "mobile"],
      ["v1", "desktop"],
    ]);
    expect(profile.tops.pages[0]).toEqual({ value: "/app", count: 2 });
    expect(profile.tops.events.map((event) => event.value)).toEqual(["signup", "upgrade"]);
  });

  it("lists sessions newest first with keyset pages and scoped events", async () => {
    const subject = { kind: "person", distinctId: "alice" } as const;
    const first = await loadProfileSessions(run, "p1", subject, undefined, 2);
    const second = await loadProfileSessions(run, "p1", subject, first.nextCursor ?? undefined, 2);

    expect(first.sessions.map((session) => session.sessionId)).toEqual(["s3", "s2"]);
    expect(second.sessions.map((session) => session.sessionId)).toEqual(["s1"]);
    expect(second.nextCursor).toBeNull();
    expect(second.sessions[0]).toMatchObject({
      entryPage: "/",
      referrer: "google.com",
      pageviews: 2,
      customEvents: 1,
      durationMs: 180_000,
    });

    const sessionEvents = await querySessionEvents(run, "p1", subject, "s1");
    expect(sessionEvents.map((event) => event.type)).toEqual([
      "pageview",
      "pageview",
      "identify",
      "event",
    ]);
    expect(
      await querySessionEvents(run, "p1", { kind: "person", distinctId: "carol" }, "s1"),
    ).toEqual([]);
  });

  it("opens an anonymous or previously identified visitor by visitor id", async () => {
    const visitor = await loadPersonProfile(run, store, "p1", { kind: "visitor", visitorId: "v3" });
    const anonymous = await loadPersonProfile(run, store, "p1", {
      kind: "visitor",
      visitorId: "v4",
    });
    const ghost = await loadPersonProfile(run, store, "p1", { kind: "visitor", visitorId: "v7" });

    expect(visitor).toMatchObject({ status: "found", linkedDistinctId: "carol" });
    expect(anonymous).toMatchObject({ status: "found", linkedDistinctId: null });
    expect(ghost).toMatchObject({ status: "found", linkedDistinctId: null });
    if (anonymous.status === "found") {
      expect(anonymous.summary.pageviews).toBe(2);
    }
  });

  it("reports missing people and visitors", async () => {
    expect(
      await loadPersonProfile(run, store, "p1", { kind: "person", distinctId: "deleted_user" }),
    ).toEqual({ status: "not_found" });
    expect(await loadPersonProfile(run, store, "p1", { kind: "visitor", visitorId: "v8" })).toEqual(
      { status: "not_found" },
    );
    expect(
      await loadPersonProfile(run, store, "p1", { kind: "person", distinctId: "bob" }),
    ).toMatchObject({ status: "found", summary: { sessions: 0 }, visitors: [] });
  });
});
