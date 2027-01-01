const WINDOW_MS = 60_000;
const MAX_REQUESTS = 240;
const MAX_BUCKETS = 20_000;

type Bucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, Bucket>();

const cleanup = (now: number): void => {
  if (buckets.size < MAX_BUCKETS) {
    return;
  }

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
};

export const isRateLimited = (key: string): boolean => {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    cleanup(now);
    return false;
  }

  bucket.count += 1;

  return bucket.count > MAX_REQUESTS;
};
