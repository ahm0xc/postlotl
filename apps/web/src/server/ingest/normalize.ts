const MAX_JSON_KEYS = 50;
const MAX_JSON_DEPTH = 3;
const MAX_JSON_STRING = 500;
const MAX_JSON_BYTES = 8_192;
const MAX_FUTURE_MS = 5 * 60_000;
const MAX_PAST_MS = 7 * 24 * 60 * 60_000;

const sanitizeJsonValue = (value: unknown, depth: number): unknown => {
  if (value === null || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string") {
    return value.slice(0, MAX_JSON_STRING);
  }

  if (Array.isArray(value)) {
    return value.slice(0, MAX_JSON_KEYS).map((item) => sanitizeJsonValue(item, depth + 1) ?? null);
  }

  if (typeof value === "object" && depth < MAX_JSON_DEPTH) {
    return sanitizeJsonObject(value as Record<string, unknown>, depth + 1);
  }

  return undefined;
};

const sanitizeJsonObject = (
  value: Record<string, unknown>,
  depth: number,
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(value).slice(0, MAX_JSON_KEYS)) {
    const sanitized = sanitizeJsonValue(item, depth);

    if (sanitized !== undefined) {
      result[key.slice(0, MAX_JSON_STRING)] = sanitized;
    }
  }

  return result;
};

export const sanitizeJson = (value: unknown): Record<string, unknown> | undefined => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const result = sanitizeJsonObject(value as Record<string, unknown>, 0);

  if (Object.keys(result).length === 0) {
    return undefined;
  }

  return Buffer.byteLength(JSON.stringify(result)) <= MAX_JSON_BYTES ? result : undefined;
};

const hasScheme = (value: string): boolean => /^[a-z][a-z0-9+.-]*:\/\//i.test(value);

export type ParsedUrl = {
  url: string;
  path: string;
  query: string | null;
  hash: string | null;
  hostname: string;
};

export const parseEventUrl = (raw: string, baseHostname: string | null): ParsedUrl => {
  if (!hasScheme(raw)) {
    const [beforeHash, hash = ""] = raw.split("#");
    const [path = "/", query = ""] = (beforeHash ?? "").split("?");

    return {
      url: raw,
      path: path || "/",
      query: query || null,
      hash: hash ? `#${hash}` : null,
      hostname: baseHostname ?? "",
    };
  }

  const url = new URL(raw);

  return {
    url: url.href,
    path: url.pathname,
    query: url.search.slice(1) || null,
    hash: url.hash || null,
    hostname: url.hostname.toLowerCase(),
  };
};

export const parseReferrer = (
  raw: string | undefined,
  baseHostname: string | null,
): { path: string; domain: string | null } | null => {
  if (!raw) {
    return null;
  }

  if (!hasScheme(raw)) {
    return { path: raw, domain: null };
  }

  try {
    const url = new URL(raw);
    const domain = url.hostname.toLowerCase();

    return {
      path: `${url.pathname}${url.search}${url.hash}`,
      domain: baseHostname && domain === baseHostname ? null : domain,
    };
  } catch {
    return null;
  }
};

export const clampTimestamp = (value: number | undefined): Date => {
  const now = Date.now();

  if (value === undefined) {
    return new Date(now);
  }

  return new Date(value >= now - MAX_PAST_MS && value <= now + MAX_FUTURE_MS ? value : now);
};
