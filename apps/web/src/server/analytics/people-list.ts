import { identityFromTraits } from "../../lib/person-identity";
import { decodeListCursor, encodeListCursor, type ListCursor } from "./people-cursor";
import { normalizeSearch, PEOPLE_PAGE_SIZE, type PeopleSort } from "./people-params";
import {
  type ActivityStats,
  countAnonymousVisitors,
  type LastDevice,
  queryActiveDistinctIds,
  queryAnonymousVisitors,
  queryIdentifiedActivity,
} from "./people-queries";
import type { PeopleStore } from "./people-store";
import type { AnalyticsRunner } from "./sql";

export const SEARCH_MATCH_LIMIT = 1000;
const MAX_FILL_ROUNDS = 6;

export type IdentifiedPersonRow = ActivityStats &
  LastDevice & { distinctId: string; name: string | null; email: string | null };

export type AnonymousRow = ActivityStats & LastDevice & { visitorId: string };

export type PeoplePage<Row> = {
  rows: Row[];
  total: number;
  nextCursor: string | null;
  searchTruncated: boolean;
};

export type ListQuery = {
  projectId: string;
  sort: PeopleSort;
  search?: string;
  cursor?: string;
  limit?: number;
};

const idleRow = (
  distinctId: string,
  traits: Record<string, unknown> | null,
): IdentifiedPersonRow => ({
  distinctId,
  ...identityFromTraits(traits),
  firstSeen: null,
  lastSeen: null,
  sessions: 0,
  pageviews: 0,
  events: 0,
  country: null,
  deviceType: null,
  browser: null,
  os: null,
});

type Collected = { row: IdentifiedPersonRow; cursor: ListCursor };

type FillState = {
  collected: Collected[];
  after: ListCursor | null;
  exhausted: boolean;
};

const fillActivePhase = async (
  run: AnalyticsRunner,
  store: PeopleStore,
  query: ListQuery,
  state: FillState,
  limit: number,
  distinctIds: string[] | null,
): Promise<void> => {
  const batch = await queryIdentifiedActivity(run, {
    projectId: query.projectId,
    sort: query.sort,
    after: state.after,
    limit: limit + 1,
    distinctIds,
  });
  const people = store.findByDistinctIds(
    query.projectId,
    batch.map((row) => row.distinctId),
  );

  for (const { sortValue, ...activity } of batch) {
    state.after = { sort: query.sort, phase: "active", value: sortValue, key: activity.distinctId };
    const stored = people.get(activity.distinctId);

    if (stored) {
      state.collected.push({
        row: { ...activity, ...identityFromTraits(stored.traits) },
        cursor: state.after,
      });
    }

    if (state.collected.length > limit) {
      return;
    }
  }

  if (batch.length <= limit) {
    state.after = { sort: query.sort, phase: "idle", value: 0, key: "" };
  }
};

const fillIdlePhase = async (
  run: AnalyticsRunner,
  store: PeopleStore,
  query: ListQuery,
  state: FillState,
  limit: number,
  search: string | null,
): Promise<void> => {
  const afterKey = state.after?.key ? state.after.key : null;
  const candidates = store.listByDistinctId(query.projectId, search, afterKey, limit + 1);
  const active = await queryActiveDistinctIds(
    run,
    query.projectId,
    candidates.map((candidate) => candidate.distinctId),
  );

  for (const candidate of candidates) {
    state.after = { sort: query.sort, phase: "idle", value: 0, key: candidate.distinctId };

    if (!active.has(candidate.distinctId)) {
      state.collected.push({
        row: idleRow(candidate.distinctId, candidate.traits),
        cursor: state.after,
      });
    }

    if (state.collected.length > limit) {
      return;
    }
  }

  if (candidates.length <= limit) {
    state.exhausted = true;
  }
};

export const listIdentifiedPeople = async (
  run: AnalyticsRunner,
  store: PeopleStore,
  query: ListQuery,
): Promise<PeoplePage<IdentifiedPersonRow>> => {
  const limit = query.limit ?? PEOPLE_PAGE_SIZE;
  const search = normalizeSearch(query.search);
  const total = store.count(query.projectId, search);
  let distinctIds: string[] | null = null;
  let searchTruncated = false;

  if (search) {
    const matches = store.searchDistinctIds(query.projectId, search, SEARCH_MATCH_LIMIT + 1);
    searchTruncated = matches.length > SEARCH_MATCH_LIMIT;
    distinctIds = matches.slice(0, SEARCH_MATCH_LIMIT);
  }

  const state: FillState = {
    collected: [],
    after: decodeListCursor(query.cursor, query.sort),
    exhausted: false,
  };

  for (
    let round = 0;
    round < MAX_FILL_ROUNDS && state.collected.length <= limit && !state.exhausted;
    round += 1
  ) {
    if (state.after?.phase === "idle") {
      await fillIdlePhase(run, store, query, state, limit, search);
    } else {
      await fillActivePhase(run, store, query, state, limit, distinctIds);
    }
  }

  const hasMore = state.collected.length > limit || !state.exhausted;
  const last = state.collected.length > limit ? state.collected[limit - 1]!.cursor : state.after;

  return {
    rows: state.collected.slice(0, limit).map((entry) => entry.row),
    total,
    nextCursor: hasMore && last ? encodeListCursor(last) : null,
    searchTruncated,
  };
};

export const listAnonymousVisitors = async (
  run: AnalyticsRunner,
  query: ListQuery,
): Promise<PeoplePage<AnonymousRow>> => {
  const limit = query.limit ?? PEOPLE_PAGE_SIZE;
  const search = normalizeSearch(query.search);
  const [batch, total] = await Promise.all([
    queryAnonymousVisitors(run, {
      projectId: query.projectId,
      sort: query.sort,
      after: decodeListCursor(query.cursor, query.sort),
      limit: limit + 1,
      search,
    }),
    countAnonymousVisitors(run, query.projectId, search),
  ]);
  const rows = batch.slice(0, limit);
  const last = rows.at(-1);

  return {
    rows: rows.map(({ sortValue: _sortValue, ...row }) => row),
    total,
    nextCursor:
      batch.length > limit && last
        ? encodeListCursor({
            sort: query.sort,
            phase: "active",
            value: last.sortValue,
            key: last.visitorId,
          })
        : null,
    searchTruncated: false,
  };
};
