import { describe, expect, it } from "vitest";

import { parseCampaign, parseUserAgent, readGeoHeaders } from "./enrich";

const userAgents = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.91 Safari/537.36",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1",
  androidPhone:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.2478.67",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0",
};

describe("parseUserAgent", () => {
  it.each([
    ["chromeMac", "Chrome", "124", "macOS", "desktop"],
    ["iphone", "Safari", "17", "iOS", "mobile"],
    ["ipad", "Safari", "16", "iOS", "tablet"],
    ["androidPhone", "Chrome", "124", "Android", "mobile"],
    ["androidTablet", "Chrome", "123", "Android", "tablet"],
    ["edgeWindows", "Microsoft Edge", "124", "Windows", "desktop"],
    ["firefoxLinux", "Firefox", "125", "Linux", "desktop"],
  ] as const)("parses %s", (key, browser, browserVersion, os, deviceType) => {
    expect(parseUserAgent(userAgents[key])).toEqual({ browser, browserVersion, os, deviceType });
  });

  it("returns nulls for an empty or unknown user agent", () => {
    expect(parseUserAgent("")).toEqual({
      browser: null,
      browserVersion: null,
      os: null,
      deviceType: null,
    });
    expect(parseUserAgent("curl-ish/1.0").deviceType).toBeNull();
  });
});

const geo = (headers: Record<string, string>) => readGeoHeaders(new Headers(headers));

describe("readGeoHeaders", () => {
  it("reads Cloudflare headers and repairs UTF-8 city names delivered as latin1", () => {
    expect(
      geo({
        "cf-ipcountry": "de",
        "cf-region-code": "BY",
        "cf-ipcity": Buffer.from("München", "utf8").toString("latin1"),
      }),
    ).toEqual({ country: "DE", region: "BY", city: "München" });
  });

  it("reads Vercel headers and decodes the URL-encoded city", () => {
    expect(
      geo({
        "x-vercel-ip-country": "US",
        "x-vercel-ip-country-region": "CA",
        "x-vercel-ip-city": "San%20Francisco",
      }),
    ).toEqual({ country: "US", region: "CA", city: "San Francisco" });
  });

  it("reads CloudFront headers", () => {
    expect(
      geo({
        "cloudfront-viewer-country": "BD",
        "cloudfront-viewer-country-region": "13",
        "cloudfront-viewer-city": "Dhaka",
      }),
    ).toEqual({ country: "BD", region: "13", city: "Dhaka" });
  });

  it("reads the base64 Netlify geo header", () => {
    const value = Buffer.from(
      JSON.stringify({ city: "Paris", country: { code: "FR" }, subdivision: { code: "IDF" } }),
    ).toString("base64");

    expect(geo({ "x-nf-geo": value })).toEqual({ country: "FR", region: "IDF", city: "Paris" });
  });

  it("ignores unknown and Tor country codes and falls through to the next provider", () => {
    expect(geo({ "cf-ipcountry": "XX" }).country).toBeNull();
    expect(geo({ "cf-ipcountry": "T1" }).country).toBeNull();
    expect(geo({ "cf-ipcountry": "XX", "x-vercel-ip-country": "NL" }).country).toBe("NL");
  });

  it("returns nulls without geo headers", () => {
    expect(geo({})).toEqual({ country: null, region: null, city: null });
    expect(geo({ "x-nf-geo": "not-base64-json" })).toEqual({
      country: null,
      region: null,
      city: null,
    });
  });
});

describe("parseCampaign", () => {
  it("extracts UTM parameters and the first known click id", () => {
    expect(
      parseCampaign(
        "utm_source=Newsletter&UTM_MEDIUM=email&utm_campaign=spring%20sale&utm_term=a&utm_content=hero&fbclid=f1&gclid=g1",
      ),
    ).toEqual({
      utmSource: "Newsletter",
      utmMedium: "email",
      utmCampaign: "spring sale",
      utmTerm: "a",
      utmContent: "hero",
      clickIdType: "gclid",
      clickId: "g1",
    });
  });

  it("returns nulls for missing or blank values", () => {
    expect(parseCampaign(null)).toEqual({
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      utmTerm: null,
      utmContent: null,
      clickIdType: null,
      clickId: null,
    });
    expect(parseCampaign("utm_source=%20&msclkid=")).toMatchObject({
      utmSource: null,
      clickIdType: null,
    });
  });
});
