import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import Database from "better-sqlite3";
import { config } from "dotenv";

import type { SpooledEvent, SpooledEventType } from "../src/server/ingest/spooled-event.ts";

const usage = `Usage: bun run seed:demo -- --project <slug> [--days 30] [--seed 1] [--dry-run]

Generates demo traffic for an existing project and writes it to the SQLite event spool
of DATA_DIR (from the environment or apps/web/.env, default ./data). The running app
drains the spool into DuckDB. --dry-run prints the plan without writing.`;

const { values: args } = parseArgs({
  options: {
    project: { type: "string" },
    days: { type: "string", default: "30" },
    seed: { type: "string", default: "1" },
    "dry-run": { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (args.help || !args.project) {
  console.error(args.help ? usage : `Refusing to run without --project <slug>.\n\n${usage}`);
  process.exit(args.help ? 0 : 1);
}

const days = Number(args.days);

if (!Number.isInteger(days) || days < 1 || days > 365) {
  console.error("--days must be a whole number between 1 and 365");
  process.exit(1);
}

const appDir = fileURLToPath(new URL("../", import.meta.url));
config({ path: join(appDir, ".env"), quiet: true });
const dataDir = resolve(appDir, process.env.DATA_DIR ?? "./data");
const sqlitePath = join(dataDir, "postlotl.sqlite");

if (!existsSync(sqlitePath)) {
  console.error(`No SQLite database at ${sqlitePath}. Start the app once or set DATA_DIR.`);
  process.exit(1);
}

const sqlite = new Database(sqlitePath);
sqlite.pragma("busy_timeout = 5000");
sqlite.pragma("foreign_keys = ON");

const project = sqlite
  .prepare<[string], { id: string; name: string }>(
    "SELECT id, name FROM project WHERE slug = ? AND deleted_at IS NULL",
  )
  .get(args.project);

if (!project) {
  console.error(`Project "${args.project}" was not found in ${sqlitePath}.`);
  process.exit(1);
}

let randomState = Number(args.seed) >>> 0 || 1;

const random = (): number => {
  randomState = (randomState + 0x6d2b79f5) >>> 0;
  let value = randomState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
};

const between = (min: number, max: number) => min + random() * (max - min);
const chance = (probability: number) => random() < probability;
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;

const weighted = <T>(items: readonly (readonly [T, number])[]): T => {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;

  for (const [item, weight] of items) {
    roll -= weight;

    if (roll <= 0) {
      return item;
    }
  }

  return items.at(-1)![0];
};

const hex = (length: number) =>
  Array.from({ length }, () => Math.floor(random() * 16).toString(16)).join("");

const uuid = () =>
  `${hex(8)}-${hex(4)}-4${hex(3)}-${pick(["8", "9", "a", "b"])}${hex(3)}-${hex(12)}`;

const hostname = "demo.postlotl.dev";

const pages = [
  ["/", "Postlotl: simple product analytics", 30],
  ["/pricing", "Pricing", 14],
  ["/features", "Features", 10],
  ["/docs", "Documentation", 9],
  ["/docs/getting-started", "Getting started", 7],
  ["/docs/tracking-script", "Tracking script", 5],
  ["/blog", "Blog", 6],
  ["/blog/self-hosting-analytics", "Self-hosting analytics in 2026", 5],
  ["/blog/duckdb-for-events", "Why we store events in DuckDB", 4],
  ["/changelog", "Changelog", 3],
  ["/about", "About", 2],
  ["/signup", "Sign up", 5],
] as const;

const landingPages = pages.map(([path, , weight]) => [path, weight] as const);
const titles = new Map<string, string>(pages.map(([path, title]) => [path, title]));

type Source = {
  referrer: string | null;
  query: string | null;
};

const sources: (readonly [() => Source, number])[] = [
  [() => ({ referrer: null, query: null }), 34],
  [() => ({ referrer: "https://www.google.com/", query: null }), 24],
  [() => ({ referrer: "https://duckduckgo.com/", query: null }), 4],
  [() => ({ referrer: "https://news.ycombinator.com/item?id=4242", query: null }), 7],
  [() => ({ referrer: "https://github.com/postlotl/postlotl", query: null }), 6],
  [() => ({ referrer: "https://www.reddit.com/r/selfhosted/", query: null }), 4],
  [() => ({ referrer: "https://t.co/xyz", query: "utm_source=twitter&utm_medium=social" }), 5],
  [
    () => ({
      referrer: null,
      query: "utm_source=newsletter&utm_medium=email&utm_campaign=launch-week",
    }),
    6,
  ],
  [
    () => ({
      referrer: "https://www.google.com/",
      query: `utm_source=google&utm_medium=cpc&utm_campaign=brand&gclid=${hex(16)}`,
    }),
    5,
  ],
  [
    () => ({
      referrer: "https://www.linkedin.com/",
      query: "utm_source=linkedin&utm_medium=social&utm_campaign=hiring-post",
    }),
    3,
  ],
  [() => ({ referrer: "https://www.producthunt.com/", query: "utm_source=producthunt" }), 2],
];

const geos = [
  ["US", "CA", "San Francisco", "America/Los_Angeles", "en-US", 26],
  ["US", "NY", "New York", "America/New_York", "en-US", 12],
  ["DE", "BE", "Berlin", "Europe/Berlin", "de-DE", 11],
  ["GB", "ENG", "London", "Europe/London", "en-GB", 9],
  ["FR", "IDF", "Paris", "Europe/Paris", "fr-FR", 6],
  ["IN", "KA", "Bengaluru", "Asia/Kolkata", "en-IN", 8],
  ["BD", "13", "Dhaka", "Asia/Dhaka", "bn-BD", 4],
  ["BR", "SP", "São Paulo", "America/Sao_Paulo", "pt-BR", 5],
  ["JP", "13", "Tokyo", "Asia/Tokyo", "ja-JP", 4],
  ["CA", "ON", "Toronto", "America/Toronto", "en-CA", 5],
  ["NL", "NH", "Amsterdam", "Europe/Amsterdam", "nl-NL", 4],
  ["AU", "NSW", "Sydney", "Australia/Sydney", "en-AU", 3],
] as const;

const devices = [
  {
    weight: 38,
    browser: "Chrome",
    version: "131",
    os: "macOS",
    deviceType: "desktop",
    screen: "1728x1117",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  },
  {
    weight: 20,
    browser: "Chrome",
    version: "131",
    os: "Windows",
    deviceType: "desktop",
    screen: "1920x1080",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  },
  {
    weight: 12,
    browser: "Safari",
    version: "18",
    os: "iOS",
    deviceType: "mobile",
    screen: "393x852",
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  },
  {
    weight: 9,
    browser: "Firefox",
    version: "133",
    os: "Linux",
    deviceType: "desktop",
    screen: "2560x1440",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  },
  {
    weight: 8,
    browser: "Safari",
    version: "18",
    os: "macOS",
    deviceType: "desktop",
    screen: "1512x982",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  },
  {
    weight: 8,
    browser: "Chrome",
    version: "131",
    os: "Android",
    deviceType: "mobile",
    screen: "412x915",
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  },
  {
    weight: 3,
    browser: "Safari",
    version: "18",
    os: "iOS",
    deviceType: "tablet",
    screen: "820x1180",
    userAgent:
      "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  },
  {
    weight: 2,
    browser: "Microsoft Edge",
    version: "131",
    os: "Windows",
    deviceType: "desktop",
    screen: "1536x864",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  },
] as const;

type Visitor = {
  id: string;
  geo: (typeof geos)[number];
  device: (typeof devices)[number];
  distinctId: string | null;
};

const nextPage: Record<string, readonly (readonly [string, number])[]> = {
  "/": [
    ["/pricing", 4],
    ["/features", 3],
    ["/docs", 2],
    ["/blog", 1],
    ["/signup", 1],
  ],
  "/pricing": [
    ["/signup", 4],
    ["/features", 2],
    ["/docs", 1],
    ["/", 1],
  ],
  "/features": [
    ["/pricing", 4],
    ["/docs", 2],
    ["/signup", 1],
  ],
  "/docs": [
    ["/docs/getting-started", 5],
    ["/docs/tracking-script", 3],
    ["/pricing", 1],
  ],
  "/docs/getting-started": [
    ["/docs/tracking-script", 4],
    ["/signup", 2],
  ],
  "/docs/tracking-script": [
    ["/docs", 2],
    ["/signup", 2],
  ],
  "/blog": [
    ["/blog/self-hosting-analytics", 3],
    ["/blog/duckdb-for-events", 3],
  ],
  "/blog/self-hosting-analytics": [
    ["/", 2],
    ["/pricing", 2],
  ],
  "/blog/duckdb-for-events": [
    ["/docs", 2],
    ["/", 1],
  ],
  "/changelog": [["/", 1]],
  "/about": [["/", 1]],
  "/signup": [["/docs/getting-started", 1]],
};

const errorSamples = [
  ["TypeError", "Cannot read properties of undefined (reading 'map')"],
  ["ReferenceError", "gtag is not defined"],
  ["Error", "Failed to fetch /api/pricing"],
] as const;

const now = Date.now();
const spool: SpooledEvent[] = [];
const identifies: { visitor: Visitor; at: number; event: SpooledEvent }[] = [];
const visitors: Visitor[] = [];
let userCounter = 0;

const newVisitor = (): Visitor => {
  const visitor: Visitor = {
    id: hex(32),
    geo: weighted(geos.map((geo) => [geo, geo[5]] as const)),
    device: weighted(devices.map((device) => [device, device.weight] as const)),
    distinctId: null,
  };
  visitors.push(visitor);
  return visitor;
};

const baseEvent = (
  type: SpooledEventType,
  visitor: Visitor,
  sessionId: string,
  path: string,
  at: number,
  query: string | null,
  referrer: string | null,
): SpooledEvent => {
  const params = new URLSearchParams(query ?? "");
  const referrerDomain = referrer ? new URL(referrer).hostname : null;
  const clickIdEntry = ["gclid", "fbclid", "msclkid"].find((key) => params.has(key));

  return {
    id: uuid(),
    projectId: project.id,
    type,
    sessionId,
    visitorId: visitor.id,
    distinctId: null,
    personId: null,
    name: null,
    url: `https://${hostname}${path}${query ? `?${query}` : ""}`,
    hostname,
    path,
    query,
    hash: null,
    referrerDomain,
    referrerPath: referrer ? new URL(referrer).pathname : null,
    title: titles.get(path) ?? path,
    screen: visitor.device.screen,
    language: visitor.geo[4],
    timezone: visitor.geo[3],
    browser: visitor.device.browser,
    browserVersion: visitor.device.version,
    os: visitor.device.os,
    deviceType: visitor.device.deviceType,
    country: visitor.geo[0],
    region: visitor.geo[1],
    city: visitor.geo[2],
    utmSource: params.get("utm_source"),
    utmMedium: params.get("utm_medium"),
    utmCampaign: params.get("utm_campaign"),
    utmTerm: params.get("utm_term"),
    utmContent: params.get("utm_content"),
    clickIdType: clickIdEntry ?? null,
    clickId: clickIdEntry ? params.get(clickIdEntry) : null,
    data: null,
    lcp: null,
    inp: null,
    cls: null,
    fcp: null,
    ttfb: null,
    duration: null,
    errorName: null,
    errorMessage: null,
    errorStack: null,
    errorSource: null,
    errorLine: null,
    errorColumn: null,
    heatmapX: null,
    heatmapY: null,
    heatmapPageWidth: null,
    heatmapPageHeight: null,
    heatmapViewportWidth: null,
    heatmapViewportHeight: null,
    heatmapScrollPct: null,
    heatmapSelector: null,
    userAgent: visitor.device.userAgent,
    occurredAt: Math.round(at),
    receivedAt: Math.round(at) + Math.floor(between(20, 400)),
  };
};

const push = (event: SpooledEvent) => {
  if (event.occurredAt <= now) {
    spool.push(event);
  }
};

const simulateSession = (visitor: Visitor, start: number) => {
  const sessionId = uuid();
  const source = weighted(sources)();
  let path: string = weighted(landingPages);
  let at = start;
  const bounce = chance(source.query?.includes("cpc") ? 0.55 : 0.42);
  const length = bounce ? 1 : Math.min(8, 2 + Math.floor(-Math.log(1 - random()) * 2));

  for (let index = 0; index < length && at <= now; index++) {
    const landing = index === 0;
    push(
      baseEvent(
        "pageview",
        visitor,
        sessionId,
        path,
        at,
        landing ? source.query : null,
        landing ? source.referrer : null,
      ),
    );

    const dwell = between(8_000, 150_000);

    if (chance(0.75)) {
      push({
        ...baseEvent(
          "performance",
          visitor,
          sessionId,
          path,
          at + Math.min(dwell, 10_000),
          null,
          null,
        ),
        ttfb: Math.round(between(40, 600)),
        fcp: Math.round(between(300, 2200)),
        lcp: Math.round(between(700, visitor.device.deviceType === "mobile" ? 5200 : 3200)),
        cls: Number(between(0, chance(0.1) ? 0.35 : 0.08).toFixed(3)),
        inp: chance(0.6) ? Math.round(between(40, 450)) : null,
        duration: Math.round(Math.min(dwell, 10_000)),
      });
    }

    if (chance(0.35)) {
      push({
        ...baseEvent("heatmap_click", visitor, sessionId, path, at + dwell / 2, null, null),
        heatmapX: Math.round(between(40, 1200)),
        heatmapY: Math.round(between(80, 2400)),
        heatmapPageWidth: 1280,
        heatmapPageHeight: 3200,
        heatmapViewportWidth: 1280,
        heatmapViewportHeight: 800,
        heatmapSelector: pick(["a.cta", "button.primary", "nav a", "footer a"]),
      });
    }

    if (chance(0.5)) {
      push({
        ...baseEvent("heatmap_scroll", visitor, sessionId, path, at + dwell * 0.8, null, null),
        heatmapScrollPct: Math.round(between(10, 100)),
      });
    }

    if (path === "/pricing" && chance(0.3)) {
      push({
        ...baseEvent("event", visitor, sessionId, path, at + dwell * 0.6, null, null),
        name: "pricing_plan_selected",
        data: { plan: pick(["hobby", "pro", "team"]), billing: pick(["monthly", "yearly"]) },
      });
    }

    if (path.startsWith("/docs") && chance(0.25)) {
      push({
        ...baseEvent("event", visitor, sessionId, path, at + dwell * 0.4, null, null),
        name: "docs_search",
        data: { query: pick(["install", "events", "identify", "self host", "duckdb"]) },
      });
    }

    if (path.startsWith("/blog/") && chance(0.08)) {
      push({
        ...baseEvent("event", visitor, sessionId, path, at + dwell * 0.9, null, null),
        name: "newsletter_subscribed",
        data: { location: "post_footer" },
      });
    }

    if (path === "/signup" && chance(0.35)) {
      const signupAt = at + dwell * 0.7;
      push({
        ...baseEvent("event", visitor, sessionId, path, signupAt, null, null),
        name: "signup_completed",
        data: { method: pick(["email", "github", "google"]) },
      });

      if (!visitor.distinctId) {
        userCounter += 1;
        visitor.distinctId = `demo_user_${userCounter}`;
      }

      const event = {
        ...baseEvent("identify", visitor, sessionId, path, signupAt + 500, null, null),
        distinctId: visitor.distinctId,
        data: {
          email: `${visitor.distinctId}@example.com`,
          plan: pick(["hobby", "pro"]),
          country: visitor.geo[0],
        },
      };

      if (event.occurredAt <= now) {
        identifies.push({ visitor, at: event.occurredAt, event });
      }
    }

    if (chance(0.02)) {
      const [name, message] = pick(errorSamples);
      push({
        ...baseEvent("error", visitor, sessionId, path, at + dwell * 0.3, null, null),
        errorName: name,
        errorMessage: message,
        errorStack: `${name}: ${message}\n    at render (https://${hostname}/assets/app.js:1:4242)`,
        errorSource: `https://${hostname}/assets/app.js`,
        errorLine: 1,
        errorColumn: 4242,
      });
    }

    at += dwell;
    path = weighted(nextPage[path] ?? [["/", 1]]);
  }
};

const hourWeights = [
  2, 1.5, 1, 1, 1, 1.5, 2.5, 4, 6, 7, 7.5, 7.5, 7, 7.5, 8, 8, 7.5, 7, 6, 5.5, 5, 4.5, 3.5, 2.5,
];

const dayMs = 86_400_000;
const firstDay = Math.floor(now / dayMs) * dayMs - (days - 1) * dayMs;

for (let day = 0; day < days; day++) {
  const dayStart = firstDay + day * dayMs;
  const weekday = new Date(dayStart).getUTCDay();
  const weekendFactor = weekday === 0 || weekday === 6 ? 0.6 : 1;
  const growth = 0.75 + (0.5 * day) / Math.max(1, days - 1);
  const sessionsToday = Math.round(between(70, 110) * weekendFactor * growth);

  for (let index = 0; index < sessionsToday; index++) {
    const hour = weighted(hourWeights.map((weight, hourOfDay) => [hourOfDay, weight] as const));
    const start = dayStart + hour * 3_600_000 + between(0, 3_600_000);
    const visitor = visitors.length > 20 && chance(0.3) ? pick(visitors) : newVisitor();
    simulateSession(visitor, start);
  }
}

const liveVisitors = Math.floor(between(2, 6));

for (let index = 0; index < liveVisitors; index++) {
  simulateSession(newVisitor(), now - between(10_000, 240_000));
}

spool.sort((a, b) => a.occurredAt - b.occurredAt);
identifies.sort((a, b) => a.at - b.at);

const counts = spool.reduce<Record<string, number>>((tally, event) => {
  tally[event.type] = (tally[event.type] ?? 0) + 1;
  return tally;
}, {});

console.info(`Project: ${project.name} (${args.project})`);
console.info(`SQLite: ${sqlitePath}`);
console.info(`Days: ${days}, visitors: ${visitors.length}, identifies: ${identifies.length}`);
console.info(`Events: ${JSON.stringify(counts)}`);

if (args["dry-run"]) {
  console.info("Dry run: nothing was written.");
  process.exit(0);
}

const insertSpool = sqlite.prepare<[string]>("INSERT INTO event_spool (payload) VALUES (?)");
const findPerson = sqlite.prepare<
  [string, string],
  { id: string; traits: string | null; first_seen_at: number; last_seen_at: number }
>(
  "SELECT id, traits, first_seen_at, last_seen_at FROM person WHERE project_id = ? AND distinct_id = ?",
);
const insertPerson = sqlite.prepare(
  "INSERT INTO person (id, project_id, distinct_id, traits, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
);
const updatePerson = sqlite.prepare(
  "UPDATE person SET traits = ?, first_seen_at = ?, last_seen_at = ? WHERE id = ?",
);
const linkVisitor = sqlite.prepare(
  `INSERT INTO person_visitor (project_id, visitor_id, person_id, linked_at) VALUES (?, ?, ?, ?)
   ON CONFLICT (project_id, visitor_id) DO UPDATE SET person_id = excluded.person_id, linked_at = excluded.linked_at`,
);

sqlite.transaction(() => {
  for (const event of spool) {
    insertSpool.run(JSON.stringify(event));
  }

  for (const { visitor, at, event } of identifies) {
    const distinctId = visitor.distinctId!;
    const existing = findPerson.get(project.id, distinctId);
    const personId = existing?.id ?? crypto.randomUUID();

    if (existing) {
      const traits = { ...(existing.traits ? JSON.parse(existing.traits) : {}), ...event.data };
      updatePerson.run(
        JSON.stringify(traits),
        Math.min(existing.first_seen_at, at),
        Math.max(existing.last_seen_at, at),
        personId,
      );
    } else {
      insertPerson.run(personId, project.id, distinctId, JSON.stringify(event.data), at, at);
    }

    linkVisitor.run(project.id, visitor.id, personId, at);
    insertSpool.run(JSON.stringify({ ...event, personId }));
  }
})();

console.info(
  `Spooled ${spool.length + identifies.length} events. Start the app (or keep it running) to drain them into DuckDB.`,
);
