import { identityFromTraits, type PersonIdentity } from "../../lib/person-identity";
import { decodeSessionCursor, encodeSessionCursor } from "./people-cursor";
import type { ProfileSubject } from "./people-params";
import {
  type ProfileSession,
  type ProfileSummary,
  type ProfileTops,
  type ProfileVisitor,
  queryProfileSessions,
  queryProfileSummary,
  queryProfileTops,
  queryProfileVisitors,
  queryVisitorLink,
} from "./people-queries";
import type { PeopleStore } from "./people-store";
import type { AnalyticsRunner } from "./sql";

export const PROFILE_SESSION_PAGE_SIZE = 20;

export type TraitEntry = {
  key: string;
  value: string;
  kind: "text" | "number" | "boolean" | "null" | "json";
};

export type ProfilePerson = PersonIdentity & {
  distinctId: string;
  traits: TraitEntry[];
  firstIdentifiedAt: number;
  lastIdentifiedAt: number;
};

export type PersonProfile =
  | { status: "not_found" }
  | {
      status: "found";
      person: ProfilePerson | null;
      visitorId: string | null;
      linkedDistinctId: string | null;
      summary: ProfileSummary;
      visitors: ProfileVisitor[];
      tops: ProfileTops;
    };

const traitEntry = (key: string, value: unknown): TraitEntry => {
  if (value === null || value === undefined) {
    return { key, value: "null", kind: "null" };
  }

  if (typeof value === "string") {
    return { key, value, kind: "text" };
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return { key, value: String(value), kind: typeof value === "number" ? "number" : "boolean" };
  }

  return { key, value: JSON.stringify(value), kind: "json" };
};

export const traitEntries = (traits: Record<string, unknown> | null): TraitEntry[] =>
  Object.entries(traits ?? {})
    .map(([key, value]) => traitEntry(key, value))
    .toSorted((a, b) => a.key.localeCompare(b.key));

const loadActivity = (run: AnalyticsRunner, projectId: string, subject: ProfileSubject) =>
  Promise.all([
    queryProfileSummary(run, projectId, subject),
    queryProfileVisitors(run, projectId, subject),
    queryProfileTops(run, projectId, subject),
  ]);

export const loadPersonProfile = async (
  run: AnalyticsRunner,
  store: PeopleStore,
  projectId: string,
  subject: ProfileSubject,
): Promise<PersonProfile> => {
  if (subject.kind === "person") {
    const stored = store.findOne(projectId, subject.distinctId);

    if (!stored) {
      return { status: "not_found" };
    }

    const [summary, visitors, tops] = await loadActivity(run, projectId, subject);

    return {
      status: "found",
      person: {
        distinctId: stored.distinctId,
        traits: traitEntries(stored.traits),
        firstIdentifiedAt: stored.firstSeenAt,
        lastIdentifiedAt: stored.lastSeenAt,
        ...identityFromTraits(stored.traits),
      },
      visitorId: null,
      linkedDistinctId: null,
      summary,
      visitors,
      tops,
    };
  }

  const [link, [summary, visitors, tops]] = await Promise.all([
    queryVisitorLink(run, projectId, subject.visitorId),
    loadActivity(run, projectId, subject),
  ]);

  if (summary.totalEvents === 0) {
    return { status: "not_found" };
  }

  const linkedPersonExists = link !== null && store.findOne(projectId, link) !== null;

  return {
    status: "found",
    person: null,
    visitorId: subject.visitorId,
    linkedDistinctId: linkedPersonExists ? link : null,
    summary,
    visitors,
    tops,
  };
};

export type SessionsPage = { sessions: ProfileSession[]; nextCursor: string | null };

export const loadProfileSessions = async (
  run: AnalyticsRunner,
  projectId: string,
  subject: ProfileSubject,
  cursor: string | undefined,
  limit = PROFILE_SESSION_PAGE_SIZE,
): Promise<SessionsPage> => {
  const batch = await queryProfileSessions(
    run,
    projectId,
    subject,
    decodeSessionCursor(cursor),
    limit + 1,
  );
  const sessions = batch.slice(0, limit);
  const last = sessions.at(-1);

  return {
    sessions,
    nextCursor:
      batch.length > limit && last
        ? encodeSessionCursor({ startedAt: last.startedAt, sessionId: last.sessionId })
        : null,
  };
};
