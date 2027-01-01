const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const patternCache = new Map<string, RegExp>();

const compilePattern = (pattern: string): RegExp => {
  const cached = patternCache.get(pattern);

  if (cached) {
    return cached;
  }

  const compiled = new RegExp(`^${pattern.split("*").map(escapeRegExp).join(".*")}$`, "i");

  patternCache.set(pattern, compiled);

  return compiled;
};

export const normalizeDomainPattern = (input: string): string => {
  let value = input.trim().toLowerCase();

  if (!value) {
    throw new Error("Enter a domain");
  }

  if (value.includes("://")) {
    value = new URL(value).hostname;
  }

  value = value.replace(/\/.*$/, "").replace(/:\d+$/, "").replace(/\.+$/, "");

  if (!value) {
    throw new Error("Enter a domain");
  }

  if (value === "*") {
    throw new Error("Use a specific pattern instead of a bare *");
  }

  if (!/^[a-z0-9.*_-]+$/.test(value)) {
    throw new Error("Domains can only contain letters, numbers, dots, hyphens and *");
  }

  if (!/[a-z0-9]/.test(value)) {
    throw new Error("Enter a valid domain");
  }

  return value;
};

export const matchesDomainPattern = (pattern: string, hostname: string): boolean =>
  compilePattern(pattern.toLowerCase()).test(hostname.toLowerCase().replace(/\.+$/, ""));

export const getOriginHostname = (origin: string | null): string | null => {
  if (!origin || origin === "null") {
    return null;
  }

  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
};

export const isOriginAllowed = (hostname: string | null, patterns: string[]): boolean => {
  if (patterns.length === 0) {
    return true;
  }

  if (!hostname) {
    return false;
  }

  return patterns.some((pattern) => matchesDomainPattern(pattern, hostname));
};
