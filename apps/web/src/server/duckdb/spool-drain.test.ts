import { type DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { SpooledEvent } from "../ingest/spooled-event";
import { applyDuckDbMigrations, duckDbMigrations } from "./migrations";
import { duckDbOptions } from "./options";
import { createSpoolDrain } from "./spool-drain";

const spooledEvent = (overrides: Partial<SpooledEvent> = {}): SpooledEvent => ({
  id: crypto.randomUUID(),
  projectId: "project-1",
  type: "pageview",
  sessionId: "session-1",
  visitorId: "a1b2c3d4e5f60718",
  distinctId: null,
  personId: null,
  name: null,
  url: "https://example.com/pricing?utm_source=newsletter",
  hostname: "example.com",
  path: "/pricing",
  query: "utm_source=newsletter",
  hash: null,
  referrerDomain: null,
  referrerPath: null,
  title: "Pricing",
  screen: "1440x900",
  language: "en-US",
  timezone: "Asia/Dhaka",
  browser: "Chrome",
  browserVersion: "124",
  os: "macOS",
  deviceType: "desktop",
  country: "BD",
  region: "13",
  city: "Dhaka",
  utmSource: "newsletter",
  utmMedium: null,
  utmCampaign: null,
  utmTerm: null,
  utmContent: null,
  clickIdType: null,
  clickId: null,
  data: { plan: "pro" },
  lcp: null,
  inp: null,
  cls: 0.05,
  fcp: null,
  ttfb: null,
  duration: 1200,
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
  heatmapScrollPct: 75,
  heatmapSelector: null,
  userAgent: "Mozilla/5.0",
  occurredAt: Date.UTC(2026, 11, 31, 18, 30),
  receivedAt: Date.UTC(2026, 11, 31, 18, 30, 1),
  ...overrides,
});

const identify = (visitorId: string, distinctId: string, occurredAt: number) =>
  spooledEvent({
    type: "identify",
    visitorId,
    distinctId,
    personId: `person-${distinctId}`,
    occurredAt,
    receivedAt: occurredAt,
  });

describe("createSpoolDrain", () => {
  let sqlite: Database.Database;
  let instance: DuckDBInstance;
  let duckdb: DuckDBConnection;
  const silentLogger = { warn: () => undefined };

  const spool = (...payloads: (SpooledEvent | string)[]) => {
    const insert = sqlite.prepare("INSERT INTO event_spool (payload) VALUES (?)");
    for (const payload of payloads) {
      insert.run(typeof payload === "string" ? payload : JSON.stringify(payload));
    }
  };

  const spoolIds = () =>
    sqlite
      .prepare<[], { id: number }>("SELECT id FROM event_spool ORDER BY id")
      .all()
      .map((row) => row.id);

  const eventIds = async () =>
    (await duckdb.runAndReadAll("SELECT id::VARCHAR FROM events ORDER BY id")).getColumnsJS()[0];

  const cursor = async () =>
    Number(
      (await duckdb.runAndReadAll("SELECT last_spool_id FROM spool_cursor")).getRowsJS()[0]![0],
    );

  beforeEach(async () => {
    sqlite = new Database(":memory:");
    sqlite.exec(
      "CREATE TABLE event_spool (id INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)",
    );
    instance = await DuckDBInstance.create(":memory:", duckDbOptions);
    duckdb = await instance.connect();
    await applyDuckDbMigrations(duckdb);
  });

  afterEach(() => {
    duckdb.closeSync();
    instance.closeSync();
    sqlite.close();
  });

  it("moves spooled events into DuckDB with their columns and empties the spool", async () => {
    const event = spooledEvent();
    spool(event);

    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });

    expect(await drain()).toEqual({ read: 1, inserted: 1, skipped: 0 });
    expect(spoolIds()).toEqual([]);
    expect(await cursor()).toBe(1);

    const [row] = (
      await duckdb.runAndReadAll(
        `SELECT id::VARCHAR AS id, occurred_at, strftime(occurred_at AT TIME ZONE 'Asia/Dhaka', '%Y-%m-%d %H:%M') AS local_time,
          data->>'plan' AS plan, country, device_type, heatmap_scroll_pct, cls, duration FROM events`,
      )
    ).getRowObjectsJS();

    expect(row).toEqual({
      id: event.id,
      occurred_at: new Date(event.occurredAt),
      local_time: "2027-01-01 00:30",
      plan: "pro",
      country: "BD",
      device_type: "desktop",
      heatmap_scroll_pct: 75,
      cls: 0.05,
      duration: 1200,
    });
  });

  it("drains at most batchSize rows per run in spool id order", async () => {
    spool(...Array.from({ length: 5 }, () => spooledEvent()));
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 2, logger: silentLogger });

    expect((await drain()).read).toBe(2);
    expect(spoolIds()).toEqual([3, 4, 5]);
    expect((await drain()).read).toBe(2);
    expect((await drain()).read).toBe(1);
    expect((await drain()).read).toBe(0);
    expect(await eventIds()).toHaveLength(5);
  });

  it("does not duplicate events when the SQLite delete was lost after the DuckDB commit", async () => {
    const events = [spooledEvent(), spooledEvent()];
    spool(...events);
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    await drain();

    const restore = sqlite.prepare("INSERT INTO event_spool (id, payload) VALUES (?, ?)");
    events.forEach((event, index) => restore.run(index + 1, JSON.stringify(event)));
    spool(spooledEvent());

    expect(await drain()).toEqual({ read: 1, inserted: 1, skipped: 0 });
    expect(spoolIds()).toEqual([]);
    expect(await eventIds()).toHaveLength(3);
  });

  it("keeps new spool rows when SQLite was recreated behind the DuckDB cursor", async () => {
    spool(spooledEvent(), spooledEvent());
    await (
      await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger })
    )();

    sqlite.close();
    sqlite = new Database(":memory:");
    sqlite.exec(
      "CREATE TABLE event_spool (id INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)",
    );
    spool(spooledEvent());

    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    spool(spooledEvent());

    expect(spoolIds()).toEqual([3, 4]);
    expect(await drain()).toEqual({ read: 2, inserted: 2, skipped: 0 });
    expect(await eventIds()).toHaveLength(4);
  });

  it("skips malformed rows without blocking the rest of the queue", async () => {
    spool(
      "{not json",
      spooledEvent(),
      spooledEvent({ id: "not-a-uuid" }),
      JSON.stringify({ ...spooledEvent(), path: null }),
      spooledEvent({ heatmapScrollPct: 900 }),
      spooledEvent(),
    );
    const warnings: unknown[][] = [];
    const drain = await createSpoolDrain({
      sqlite,
      duckdb,
      batchSize: 100,
      logger: { warn: (...args: unknown[]) => warnings.push(args) },
    });

    expect(await drain()).toEqual({ read: 6, inserted: 2, skipped: 4 });
    expect(warnings).toHaveLength(4);
    expect(spoolIds()).toEqual([]);
    expect(await cursor()).toBe(6);
  });

  it("keeps the spool and cursor untouched when the DuckDB write fails", async () => {
    spool(spooledEvent(), spooledEvent());
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    await duckdb.run("ALTER TABLE events RENAME TO events_moved");

    await expect(drain()).rejects.toThrow();
    expect(spoolIds()).toEqual([1, 2]);
    expect(await cursor()).toBe(0);

    await duckdb.run("ALTER TABLE events_moved RENAME TO events");
    expect((await drain()).inserted).toBe(2);
  });
});

describe("person_visitor mirror", () => {
  let sqlite: Database.Database;
  let instance: DuckDBInstance;
  let duckdb: DuckDBConnection;
  const silentLogger = { warn: () => undefined };
  const projectId = "project-1";

  const spool = (...payloads: SpooledEvent[]) => {
    const insert = sqlite.prepare("INSERT INTO event_spool (payload) VALUES (?)");
    for (const payload of payloads) {
      insert.run(JSON.stringify(payload));
    }
  };

  const links = async () =>
    (
      await duckdb.runAndReadAll(
        "SELECT visitor_id, distinct_id, person_id, epoch_ms(linked_at)::INTEGER AS linked_at FROM person_visitor ORDER BY visitor_id",
      )
    ).getRowObjectsJS();

  const eventsByPerson = async () =>
    (
      await duckdb.runAndReadAll(
        `SELECT pv.distinct_id, count(*)::INTEGER AS events
         FROM events e
         JOIN person_visitor pv ON pv.project_id = e.project_id AND pv.visitor_id = e.visitor_id
         WHERE e.project_id = $projectId
         GROUP BY pv.distinct_id ORDER BY pv.distinct_id`,
        { projectId },
      )
    ).getRowObjectsJS();

  beforeEach(async () => {
    sqlite = new Database(":memory:");
    sqlite.exec(
      "CREATE TABLE event_spool (id INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)",
    );
    instance = await DuckDBInstance.create(":memory:", duckDbOptions);
    duckdb = await instance.connect();
    await applyDuckDbMigrations(duckdb);
  });

  afterEach(() => {
    duckdb.closeSync();
    instance.closeSync();
    sqlite.close();
  });

  it("links visitors from identify rows and replaces the link on a later identify", async () => {
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });

    spool(spooledEvent({ visitorId: "v1" }), identify("v1", "alice", 1000));
    await drain();
    expect(await links()).toEqual([
      { visitor_id: "v1", distinct_id: "alice", person_id: "person-alice", linked_at: 1000 },
    ]);

    spool(spooledEvent({ visitorId: "v1" }), identify("v1", "bob", 2000));
    await drain();
    expect(await links()).toEqual([
      { visitor_id: "v1", distinct_id: "bob", person_id: "person-bob", linked_at: 2000 },
    ]);
    expect(await eventsByPerson()).toEqual([{ distinct_id: "bob", events: 4 }]);
  });

  it("keeps the last identify per visitor within one batch in spool order", async () => {
    spool(
      identify("v1", "alice", 3000),
      identify("v2", "carol", 1000),
      identify("v1", "bob", 1000),
      spooledEvent({ visitorId: "v3" }),
    );
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });

    expect(await drain()).toEqual({ read: 4, inserted: 4, skipped: 0 });
    expect(await links()).toEqual([
      { visitor_id: "v1", distinct_id: "bob", person_id: "person-bob", linked_at: 1000 },
      { visitor_id: "v2", distinct_id: "carol", person_id: "person-carol", linked_at: 1000 },
    ]);
  });

  it("scopes links by project and ignores identify rows that fail to encode", async () => {
    spool(
      identify("v1", "alice", 1000),
      { ...identify("v1", "dave", 1000), projectId: "project-2" },
      { ...identify("v1", "mallory", 2000), id: "not-a-uuid" },
    );
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });

    expect(await drain()).toEqual({ read: 3, inserted: 2, skipped: 1 });
    const rows = (
      await duckdb.runAndReadAll(
        "SELECT project_id, distinct_id FROM person_visitor ORDER BY project_id",
      )
    ).getRowsJS();
    expect(rows).toEqual([
      ["project-1", "alice"],
      ["project-2", "dave"],
    ]);
  });

  it("does not reapply an older link when the SQLite delete was lost after the DuckDB commit", async () => {
    const first = identify("v1", "alice", 1000);
    spool(first);
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    await drain();

    sqlite
      .prepare("INSERT INTO event_spool (id, payload) VALUES (?, ?)")
      .run(1, JSON.stringify(first));
    spool(identify("v1", "bob", 2000));

    expect(await drain()).toEqual({ read: 1, inserted: 1, skipped: 0 });
    expect(await links()).toEqual([
      { visitor_id: "v1", distinct_id: "bob", person_id: "person-bob", linked_at: 2000 },
    ]);
    expect(await drain()).toEqual({ read: 0, inserted: 0, skipped: 0 });
    expect(await links()).toHaveLength(1);
  });

  it("rolls back links together with the events when the batch fails", async () => {
    spool(identify("v1", "alice", 1000));
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    await duckdb.run("ALTER TABLE person_visitor RENAME TO person_visitor_moved");

    await expect(drain()).rejects.toThrow();
    await duckdb.run("ALTER TABLE person_visitor_moved RENAME TO person_visitor");
    expect(await links()).toEqual([]);
    expect(
      (await duckdb.runAndReadAll("SELECT count(*)::INTEGER FROM events")).getRowsJS(),
    ).toEqual([[0]]);

    await drain();
    expect(await links()).toHaveLength(1);
  });

  it("backfills the mirror from identify events stored before the migration", async () => {
    const mirrorMigration = duckDbMigrations.find((migration) =>
      migration.name.endsWith("create_person_visitor"),
    )!;
    const drain = await createSpoolDrain({ sqlite, duckdb, batchSize: 100, logger: silentLogger });
    spool(
      spooledEvent({ visitorId: "v1" }),
      identify("v1", "alice", 1000),
      identify("v2", "carol", 1000),
      { ...identify("v1", "bob", 500), receivedAt: 2000 },
      identify("v2", "dave", 900),
      { ...identify("v2", "dave", 900), receivedAt: 1000 },
      spooledEvent({ visitorId: "v3" }),
    );
    await drain();

    await duckdb.run("DROP TABLE person_visitor");
    await duckdb.run("DELETE FROM schema_migrations WHERE name = $name", {
      name: mirrorMigration.name,
    });

    expect(await applyDuckDbMigrations(duckdb)).toEqual([mirrorMigration.name]);
    expect(await links()).toEqual([
      { visitor_id: "v1", distinct_id: "bob", person_id: null, linked_at: 500 },
      { visitor_id: "v2", distinct_id: "dave", person_id: null, linked_at: 900 },
    ]);
    expect(await eventsByPerson()).toEqual([
      { distinct_id: "bob", events: 3 },
      { distinct_id: "dave", events: 3 },
    ]);
  });
});

describe("applyDuckDbMigrations", () => {
  it("applies each migration once and rolls back a failing one", async () => {
    const instance = await DuckDBInstance.create(":memory:", duckDbOptions);
    const connection = await instance.connect();

    try {
      const migrations = [
        { name: "0001_create_a", sql: "CREATE TABLE a (id INTEGER)" },
        { name: "0002_broken", sql: "CREATE TABLE b (id INTEGER); SELECT * FROM missing_table" },
      ];

      await expect(applyDuckDbMigrations(connection, migrations)).rejects.toThrow("0002_broken");
      expect(await applyDuckDbMigrations(connection, migrations.slice(0, 1))).toEqual([]);

      const tables = (
        await connection.runAndReadAll("SELECT table_name FROM duckdb_tables() ORDER BY table_name")
      ).getColumnsJS()[0];
      expect(tables).toEqual(["a", "schema_migrations"]);
    } finally {
      connection.closeSync();
      instance.closeSync();
    }
  });
});
