import { getParser } from "bowser";

export type DeviceType = "desktop" | "mobile" | "tablet";

export type UserAgentDetails = {
  browser: string | null;
  browserVersion: string | null;
  os: string | null;
  deviceType: DeviceType | null;
};

export type GeoDetails = {
  country: string | null;
  region: string | null;
  city: string | null;
};

export type CampaignDetails = {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  clickIdType: string | null;
  clickId: string | null;
};

const MAX_CAMPAIGN_VALUE = 255;
const MAX_CITY = 128;

const deviceTypes = new Set<string>(["desktop", "mobile", "tablet"]);

export const clickIdParams = [
  "gclid",
  "gbraid",
  "wbraid",
  "dclid",
  "fbclid",
  "msclkid",
  "ttclid",
  "twclid",
  "li_fat_id",
  "rdt_cid",
  "epik",
  "sccid",
  "yclid",
] as const;

const orNull = (value: string | undefined | null): string | null => value?.trim() || null;

export const parseUserAgent = (userAgent: string): UserAgentDetails => {
  if (!userAgent) {
    return { browser: null, browserVersion: null, os: null, deviceType: null };
  }

  const parser = getParser(userAgent);
  const platformType = parser.getPlatformType(true);

  return {
    browser: orNull(parser.getBrowserName()),
    browserVersion: orNull(parser.getBrowserVersion()?.split(".")[0]),
    os: orNull(parser.getOSName()),
    deviceType: deviceTypes.has(platformType) ? (platformType as DeviceType) : null,
  };
};

const normalizeCountry = (value: string | null): string | null => {
  const code = value?.trim().toUpperCase();

  return code && /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : null;
};

const normalizeRegion = (value: string | null): string | null => {
  const code = value?.trim().toUpperCase();

  return code && /^[A-Z0-9]{1,3}$/.test(code) ? code : null;
};

const charCodes = (text: string): number[] => Array.from(text, (char) => char.charCodeAt(0));

const looksLikeMisdecodedUtf8 = (text: string): boolean => {
  const codes = charCodes(text);
  return codes.some((code) => code >= 0x80) && codes.every((code) => code <= 0xff);
};

const decodeHeaderText = (value: string): string => {
  let text = value;

  if (/%[0-9a-f]{2}/i.test(text)) {
    try {
      text = decodeURIComponent(text);
    } catch {
      return text;
    }
  }

  if (looksLikeMisdecodedUtf8(text)) {
    const utf8 = Buffer.from(text, "latin1").toString("utf8");

    if (!utf8.includes("\uFFFD")) {
      text = utf8;
    }
  }

  return text;
};

const normalizeCity = (value: string | null): string | null => {
  const city = value ? decodeHeaderText(value).trim() : "";

  return city ? city.slice(0, MAX_CITY) : null;
};

type NetlifyGeo = {
  city?: string;
  country?: { code?: string };
  subdivision?: { code?: string };
};

const readNetlifyGeo = (headers: Headers): NetlifyGeo | null => {
  const raw = headers.get("x-nf-geo");

  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as NetlifyGeo;
  } catch {
    return null;
  }
};

type GeoSource = (headers: Headers) => [country: unknown, region: unknown, city: unknown];

const geoSources: GeoSource[] = [
  (h) => [h.get("cf-ipcountry"), h.get("cf-region-code"), h.get("cf-ipcity")],
  (h) => [
    h.get("x-vercel-ip-country"),
    h.get("x-vercel-ip-country-region"),
    h.get("x-vercel-ip-city"),
  ],
  (h) => [
    h.get("cloudfront-viewer-country"),
    h.get("cloudfront-viewer-country-region"),
    h.get("cloudfront-viewer-city"),
  ],
  (h) => {
    const geo = readNetlifyGeo(h);
    return [geo?.country?.code, geo?.subdivision?.code, geo?.city];
  },
  (h) => [h.get("x-appengine-country"), h.get("x-appengine-region"), h.get("x-appengine-city")],
];

const asString = (value: unknown): string | null => (typeof value === "string" ? value : null);

export const readGeoHeaders = (headers: Headers): GeoDetails => {
  for (const source of geoSources) {
    const [country, region, city] = source(headers).map(asString);
    const countryCode = normalizeCountry(country ?? null);

    if (countryCode) {
      return {
        country: countryCode,
        region: normalizeRegion(region ?? null),
        city: normalizeCity(city ?? null),
      };
    }
  }

  return { country: null, region: null, city: null };
};

export const parseCampaign = (query: string | null): CampaignDetails => {
  const params = new URLSearchParams(query ?? "");
  const lowerCased = new Map<string, string>();

  for (const [key, value] of params) {
    const name = key.toLowerCase();

    if (!lowerCased.has(name) && value.trim()) {
      lowerCased.set(name, value.trim().slice(0, MAX_CAMPAIGN_VALUE));
    }
  }

  const clickIdType = clickIdParams.find((param) => lowerCased.has(param)) ?? null;

  return {
    utmSource: lowerCased.get("utm_source") ?? null,
    utmMedium: lowerCased.get("utm_medium") ?? null,
    utmCampaign: lowerCased.get("utm_campaign") ?? null,
    utmTerm: lowerCased.get("utm_term") ?? null,
    utmContent: lowerCased.get("utm_content") ?? null,
    clickIdType,
    clickId: clickIdType ? (lowerCased.get(clickIdType) ?? null) : null,
  };
};
