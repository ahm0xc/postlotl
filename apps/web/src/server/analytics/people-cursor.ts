import { z } from "zod";

import { type PeopleSort, peopleSorts } from "./people-params";

export type ListPhase = "active" | "idle";

export type ListCursor = { sort: PeopleSort; phase: ListPhase; value: number; key: string };

const listCursorSchema = z.object({
  s: z.enum(peopleSorts),
  p: z.enum(["active", "idle"]),
  v: z.number().int(),
  k: z.string().max(256),
});

const encodeJson = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

const decodeJson = (value: string): unknown => {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return null;
  }
};

export const encodeListCursor = (cursor: ListCursor): string =>
  encodeJson({ s: cursor.sort, p: cursor.phase, v: cursor.value, k: cursor.key });

export const decodeListCursor = (
  value: string | undefined,
  sort: PeopleSort,
): ListCursor | null => {
  if (!value) {
    return null;
  }

  const parsed = listCursorSchema.safeParse(decodeJson(value));

  return parsed.success && parsed.data.s === sort
    ? { sort, phase: parsed.data.p, value: parsed.data.v, key: parsed.data.k }
    : null;
};

export type SessionCursor = { startedAt: number; sessionId: string };

const sessionCursorSchema = z.object({ t: z.number().int(), s: z.string().min(1).max(256) });

export const encodeSessionCursor = (cursor: SessionCursor): string =>
  encodeJson({ t: cursor.startedAt, s: cursor.sessionId });

export const decodeSessionCursor = (value: string | undefined): SessionCursor | null => {
  if (!value) {
    return null;
  }

  const parsed = sessionCursorSchema.safeParse(decodeJson(value));

  return parsed.success ? { startedAt: parsed.data.t, sessionId: parsed.data.s } : null;
};
