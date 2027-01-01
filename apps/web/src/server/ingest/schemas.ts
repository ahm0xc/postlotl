import { z } from "zod";

const jsonRecord = z.record(z.string(), z.unknown());
const metric = z.number().nonnegative().max(600_000).optional();

const basePayload = z.object({
  projectSlug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
  visitorId: z.string().regex(/^[a-f0-9]{8,64}$/i),
  sessionId: z.string().min(1).max(64),
  url: z.string().min(1).max(2_048),
  title: z.string().max(500).optional().default(""),
  screen: z
    .string()
    .regex(/^\d{1,5}x\d{1,5}$/)
    .optional()
    .default(""),
  language: z.string().max(35).optional().default(""),
  timezone: z.string().max(64).optional().default(""),
  timestamp: z.number().int().nonnegative().optional(),
  referrer: z.string().max(2_048).optional(),
});

const eventPayload = basePayload.extend({
  name: z.string().trim().min(1).max(50),
  data: jsonRecord.optional(),
});

const identifyPayload = basePayload.extend({
  distinctId: z.string().trim().min(1).max(128),
  traits: jsonRecord.optional(),
});

const performancePayload = basePayload.extend({
  lcp: metric,
  inp: metric,
  cls: metric,
  fcp: metric,
  ttfb: metric,
  duration: z.number().int().nonnegative().max(86_400_000),
});

const errorPayload = basePayload.extend({
  name: z.string().trim().min(1).max(100),
  message: z.string().min(1).max(1_000),
  stack: z.string().max(2_000).optional(),
  source: z.string().max(2_048).optional(),
  line: z.number().int().nonnegative().optional(),
  column: z.number().int().nonnegative().optional(),
});

const heatmapClick = z.object({
  type: z.literal("click"),
  x: z.number().int().min(0).max(1_000_000),
  y: z.number().int().min(0).max(1_000_000),
  pageWidth: z.number().int().min(0).max(1_000_000),
  pageHeight: z.number().int().min(0).max(1_000_000),
  viewportWidth: z.number().int().min(0).max(1_000_000),
  viewportHeight: z.number().int().min(0).max(1_000_000),
  selector: z.string().max(256).optional(),
});

const heatmapScroll = z.object({
  type: z.literal("scroll"),
  scrollPct: z.number().int().min(0).max(100),
});

const heatmapPayload = basePayload.extend({
  events: z
    .array(z.discriminatedUnion("type", [heatmapClick, heatmapScroll]))
    .min(1)
    .max(64),
});

export const collectSchemas = {
  pageview: basePayload,
  event: eventPayload,
  identify: identifyPayload,
  performance: performancePayload,
  error: errorPayload,
  heatmap: heatmapPayload,
} as const;

export type CollectType = keyof typeof collectSchemas;

export type BaseInput = z.infer<typeof basePayload>;
export type PageviewInput = z.infer<typeof basePayload>;
export type EventInput = z.infer<typeof eventPayload>;
export type IdentifyInput = z.infer<typeof identifyPayload>;
export type PerformanceInput = z.infer<typeof performancePayload>;
export type ErrorInput = z.infer<typeof errorPayload>;
export type HeatmapInput = z.infer<typeof heatmapPayload>;

export const collectTypes = Object.keys(collectSchemas) as CollectType[];

export const isCollectType = (value: string): value is CollectType =>
  collectTypes.includes(value as CollectType);
