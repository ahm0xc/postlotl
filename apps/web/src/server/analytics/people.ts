import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireProjectAccess } from "../access";
import { db } from "../db";
import { queryAnalytics } from "../duckdb/client";
import { listAnonymousVisitors, listIdentifiedPeople } from "./people-list";
import { cursorSchema, peopleListInputSchema, slugSchema, subjectSchema } from "./people-params";
import { loadPersonProfile, loadProfileSessions } from "./people-profile";
import { countAnonymousVisitors, projectHasEvents, querySessionEvents } from "./people-queries";
import { createPeopleStore } from "./people-store";
import type { AnalyticsRunner } from "./sql";

const runAnalytics: AnalyticsRunner = (sql, params) => queryAnalytics(sql, params);

const peopleStore = () => createPeopleStore(db);

export const getPeopleList = createServerFn({ method: "GET" })
  .validator(peopleListInputSchema)
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    const query = {
      projectId: access.project.id,
      sort: data.sort,
      search: data.search,
      cursor: data.cursor,
    };

    return data.view === "identified"
      ? {
          view: "identified" as const,
          ...(await listIdentifiedPeople(runAnalytics, peopleStore(), query)),
        }
      : { view: "anonymous" as const, ...(await listAnonymousVisitors(runAnalytics, query)) };
  });

export const getPeopleOverview = createServerFn({ method: "GET" })
  .validator(z.object({ slug: slugSchema }))
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    const projectId = access.project.id;
    const [anonymous, hasEvents] = await Promise.all([
      countAnonymousVisitors(runAnalytics, projectId, null),
      projectHasEvents(runAnalytics, projectId),
    ]);

    return { identified: peopleStore().count(projectId, null), anonymous, hasEvents };
  });

export const getPersonProfile = createServerFn({ method: "GET" })
  .validator(z.object({ slug: slugSchema, subject: subjectSchema }))
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    return loadPersonProfile(runAnalytics, peopleStore(), access.project.id, data.subject);
  });

export const getPersonSessions = createServerFn({ method: "GET" })
  .validator(
    z.object({ slug: slugSchema, subject: subjectSchema, cursor: cursorSchema.optional() }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    return loadProfileSessions(runAnalytics, access.project.id, data.subject, data.cursor);
  });

export const getSessionEvents = createServerFn({ method: "GET" })
  .validator(
    z.object({ slug: slugSchema, subject: subjectSchema, sessionId: z.string().min(1).max(256) }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.slug);
    return querySessionEvents(runAnalytics, access.project.id, data.subject, data.sessionId);
  });
