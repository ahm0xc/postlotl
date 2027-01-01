import { and, asc, count, desc, eq, gt, inArray, or, type SQL, sql } from "drizzle-orm";

import type { Db } from "../db";
import { person } from "../db/analytics-schema";

export type StoredPerson = {
  id: string;
  distinctId: string;
  traits: Record<string, unknown> | null;
  firstSeenAt: number;
  lastSeenAt: number;
};

export type PeopleStore = {
  count: (projectId: string, search: string | null) => number;
  searchDistinctIds: (projectId: string, search: string, limit: number) => string[];
  findByDistinctIds: (
    projectId: string,
    distinctIds: readonly string[],
  ) => Map<string, StoredPerson>;
  findOne: (projectId: string, distinctId: string) => StoredPerson | null;
  listByDistinctId: (
    projectId: string,
    search: string | null,
    after: string | null,
    limit: number,
  ) => StoredPerson[];
};

const matchesSearch = (search: string): SQL =>
  or(
    sql`instr(lower(${person.distinctId}), ${search}) > 0`,
    sql`exists (
      select 1 from json_each(${person.traits})
      where json_each.type in ('text', 'integer', 'real')
        and instr(lower(json_each.value), ${search}) > 0
    )`,
  )!;

const scopeWhere = (projectId: string, search: string | null): SQL =>
  search
    ? and(eq(person.projectId, projectId), matchesSearch(search))!
    : eq(person.projectId, projectId);

const columns = {
  id: person.id,
  distinctId: person.distinctId,
  traits: person.traits,
  firstSeenAt: person.firstSeenAt,
  lastSeenAt: person.lastSeenAt,
};

const toStored = (row: {
  id: string;
  distinctId: string;
  traits: Record<string, unknown> | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
}): StoredPerson => ({
  id: row.id,
  distinctId: row.distinctId,
  traits: row.traits,
  firstSeenAt: row.firstSeenAt.getTime(),
  lastSeenAt: row.lastSeenAt.getTime(),
});

const LOOKUP_CHUNK = 500;

export const createPeopleStore = (db: Db): PeopleStore => ({
  count: (projectId, search) =>
    db.select({ total: count() }).from(person).where(scopeWhere(projectId, search)).get()?.total ??
    0,

  searchDistinctIds: (projectId, search, limit) =>
    db
      .select({ distinctId: person.distinctId })
      .from(person)
      .where(scopeWhere(projectId, search))
      .orderBy(desc(person.lastSeenAt), person.distinctId)
      .limit(limit)
      .all()
      .map((row) => row.distinctId),

  findByDistinctIds: (projectId, distinctIds) => {
    const found = new Map<string, StoredPerson>();

    for (let start = 0; start < distinctIds.length; start += LOOKUP_CHUNK) {
      const chunk = distinctIds.slice(start, start + LOOKUP_CHUNK);
      const rows = db
        .select(columns)
        .from(person)
        .where(and(eq(person.projectId, projectId), inArray(person.distinctId, chunk)))
        .all();

      for (const row of rows) {
        found.set(row.distinctId, toStored(row));
      }
    }

    return found;
  },

  findOne: (projectId, distinctId) => {
    const row = db
      .select(columns)
      .from(person)
      .where(and(eq(person.projectId, projectId), eq(person.distinctId, distinctId)))
      .get();

    return row ? toStored(row) : null;
  },

  listByDistinctId: (projectId, search, after, limit) =>
    db
      .select(columns)
      .from(person)
      .where(
        after === null
          ? scopeWhere(projectId, search)
          : and(scopeWhere(projectId, search), gt(person.distinctId, after)),
      )
      .orderBy(asc(person.distinctId))
      .limit(limit)
      .all()
      .map(toStored),
});
