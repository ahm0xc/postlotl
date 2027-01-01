import { describe, expect, it } from "vitest";

import { activeFilters, buildSessionFilterClause, filtersSchema, parseFilters } from "./filters";
import { createSqlParams } from "./sql";
import { isValidTimeZone } from "./timezone";

describe("parseFilters", () => {
  it("keeps known string filters and drops everything else", () => {
    expect(
      parseFilters({
        country: "DE",
        page: "/pricing",
        referrer: "",
        range: "7d",
        os: 4,
        browser: "x".repeat(600),
      }),
    ).toEqual({ country: "DE", page: "/pricing", referrer: "" });
  });

  it("lists active filters in a stable order", () => {
    expect(activeFilters({ os: "macOS", page: "/" })).toEqual([
      ["page", "/"],
      ["os", "macOS"],
    ]);
  });
});

describe("filtersSchema", () => {
  it("rejects unknown keys", () => {
    expect(filtersSchema.safeParse({ country: "DE" }).success).toBe(true);
    expect(filtersSchema.safeParse({ "1=1; --": "x" }).success).toBe(false);
  });
});

describe("buildSessionFilterClause", () => {
  it("binds every value as a parameter", () => {
    const params = createSqlParams();
    const clause = buildSessionFilterClause(
      { page: "/pricing", country: "DE'; DROP TABLE events; --", referrer: "" },
      params,
    );

    expect(clause).toBe("list_contains(s.paths, $p1) AND s.referrer IS NULL AND s.country = $p2");
    expect(params.values).toEqual({ p1: "/pricing", p2: "DE'; DROP TABLE events; --" });
  });

  it("matches everything without filters", () => {
    expect(buildSessionFilterClause({}, createSqlParams())).toBe("TRUE");
  });
});

describe("isValidTimeZone", () => {
  it("accepts IANA zones and rejects anything else", () => {
    expect(isValidTimeZone("Europe/Berlin")).toBe(true);
    expect(isValidTimeZone("America/Argentina/Buenos_Aires")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("UTC'; --")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});
