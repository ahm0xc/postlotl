import { getRequestIP } from "@tanstack/react-start/server";
import { and, eq, isNull } from "drizzle-orm";
import { isbot } from "isbot";

import { db } from "../db";
import * as schema from "../db/schema";
import { getOriginHostname, isOriginAllowed } from "./domains";
import { parseUserAgent, readGeoHeaders } from "./enrich";
import { clampTimestamp } from "./normalize";
import { isRateLimited } from "./rate-limit";
import {
  recordError,
  recordEvent,
  recordHeatmap,
  recordIdentify,
  recordPageview,
  recordPerformance,
} from "./record";
import {
  collectSchemas,
  type CollectType,
  type ErrorInput,
  type EventInput,
  type HeatmapInput,
  type IdentifyInput,
  type PageviewInput,
  type PerformanceInput,
} from "./schemas";

const MAX_BODY_BYTES = 65_536;

const corsHeaders = (origin: string | null): Headers => {
  const headers = new Headers({ Vary: "Origin" });

  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
  }

  return headers;
};

export const handleCollectOptions = (request: Request): Response => {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);

  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type");
  headers.set("Access-Control-Max-Age", "86400");

  return new Response(null, { status: 204, headers });
};

const noContent = (origin: string | null, withCors = true): Response =>
  new Response(null, {
    status: 204,
    headers: withCors ? corsHeaders(origin) : { Vary: "Origin" },
  });

const invalidPayload = (origin: string | null): Response =>
  Response.json({ error: "invalid_payload" }, { status: 400, headers: corsHeaders(origin) });

const getClientIp = (request: Request): string => {
  const header = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();

  if (header) {
    return header;
  }

  try {
    return getRequestIP({ xForwardedFor: true }) ?? request.headers.get("x-real-ip") ?? "unknown";
  } catch {
    return request.headers.get("x-real-ip") ?? "unknown";
  }
};

const readBody = async (request: Request): Promise<string | null> => {
  const contentLength = Number(request.headers.get("content-length") ?? "");

  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return null;
  }

  const text = await request.text();

  return Buffer.byteLength(text) > MAX_BODY_BYTES ? null : text;
};

export const handleCollect = async (request: Request, type: CollectType): Promise<Response> => {
  const origin = request.headers.get("origin");

  const text = await readBody(request);

  if (text === null) {
    return new Response(null, { status: 413, headers: corsHeaders(origin) });
  }

  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    return invalidPayload(origin);
  }

  const parsed = collectSchemas[type].safeParse(json);

  if (!parsed.success) {
    return invalidPayload(origin);
  }

  const input = parsed.data as PageviewInput & Record<string, unknown>;
  const [project] = await db
    .select({ id: schema.project.id })
    .from(schema.project)
    .where(and(eq(schema.project.slug, input.projectSlug), isNull(schema.project.deletedAt)))
    .limit(1);

  if (!project) {
    return new Response(null, { status: 404, headers: corsHeaders(origin) });
  }

  const domains = await db
    .select({ pattern: schema.projectDomain.pattern })
    .from(schema.projectDomain)
    .where(eq(schema.projectDomain.projectId, project.id));

  const originHostname = getOriginHostname(origin);

  if (
    !isOriginAllowed(
      originHostname,
      domains.map((row) => row.pattern),
    )
  ) {
    return noContent(origin, false);
  }

  const userAgent = request.headers.get("user-agent") ?? "";

  if (isbot(userAgent)) {
    return noContent(origin);
  }

  const ip = getClientIp(request);

  if (ip !== "unknown" && isRateLimited(`${project.id}:${ip}`)) {
    return new Response(null, { status: 429, headers: corsHeaders(origin) });
  }

  const receivedAt = Date.now();
  const meta = {
    originHostname,
    userAgent,
    client: { ...parseUserAgent(userAgent), ...readGeoHeaders(request.headers) },
    occurredAt: clampTimestamp(input.timestamp, receivedAt),
    receivedAt,
  };

  switch (type) {
    case "pageview":
      recordPageview(project.id, parsed.data as PageviewInput, meta);
      break;
    case "event":
      recordEvent(project.id, parsed.data as EventInput, meta);
      break;
    case "identify":
      recordIdentify(project.id, parsed.data as IdentifyInput, meta);
      break;
    case "performance":
      recordPerformance(project.id, parsed.data as PerformanceInput, meta);
      break;
    case "error":
      recordError(project.id, parsed.data as ErrorInput, meta);
      break;
    case "heatmap":
      recordHeatmap(project.id, parsed.data as HeatmapInput, meta);
      break;
  }

  return noContent(origin);
};
