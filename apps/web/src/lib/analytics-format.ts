const compactNumber = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const fullNumber = new Intl.NumberFormat("en-US");

export const formatCount = (value: number): string =>
  value >= 10_000 ? compactNumber.format(value) : fullNumber.format(value);

export const formatFullCount = (value: number): string => fullNumber.format(value);

export const formatPercent = (ratio: number | null, digits = 0): string =>
  ratio === null ? "–" : `${(ratio * 100).toFixed(digits)}%`;

export const formatDuration = (ms: number | null): string => {
  if (ms === null) {
    return "–";
  }

  const totalSeconds = Math.round(ms / 1000);

  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m ${seconds}s`;
};

export const formatDecimal = (value: number | null, digits = 1): string =>
  value === null ? "–" : value.toFixed(digits);

export type Change = { ratio: number; direction: "up" | "down" | "flat" } | null;

export const computeChange = (current: number | null, previous: number | null): Change => {
  if (current === null || previous === null || previous === 0) {
    return null;
  }

  const ratio = (current - previous) / previous;

  return {
    ratio,
    direction: Math.abs(ratio) < 0.005 ? "flat" : ratio > 0 ? "up" : "down",
  };
};

const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const parseBucket = (bucket: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}))?$/.exec(bucket);

  if (!match) {
    return null;
  }

  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: match[4] === undefined ? null : Number(match[4]),
  };
};

export const formatBucketLabel = (bucket: string, style: "axis" | "full" = "axis"): string => {
  const parts = parseBucket(bucket);

  if (!parts) {
    return bucket;
  }

  const date = `${monthNames[parts.month - 1]} ${parts.day}`;

  if (parts.hour === null) {
    return style === "full" ? `${date}, ${parts.year}` : date;
  }

  const hour = `${String(parts.hour).padStart(2, "0")}:00`;

  return style === "full" ? `${date}, ${hour}` : hour;
};

export const isMidnightBucket = (bucket: string): boolean => bucket.endsWith("T00");
