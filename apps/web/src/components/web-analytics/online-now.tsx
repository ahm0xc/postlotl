import { useQuery } from "@tanstack/react-query";

import { formatFullCount } from "~/lib/analytics-format";
import { getOnlineVisitors } from "~/server/analytics/web-analytics";

export const ONLINE_POLL_MS = 30_000;

export function OnlineNow({ slug }: { slug: string }) {
  const query = useQuery({
    queryKey: ["analytics", slug, "online"],
    queryFn: () => getOnlineVisitors({ data: { slug } }),
    refetchInterval: ONLINE_POLL_MS,
  });
  const visitors = query.data?.visitors;

  return (
    <div
      className="text-caption text-muted-foreground flex items-center gap-2"
      aria-live="polite"
      title="Distinct visitors with any event in the last 5 minutes"
    >
      <span className="relative flex size-2">
        <span
          className={`absolute inline-flex size-full rounded-full ${visitors ? "bg-[#22c55e]" : "bg-[var(--muted-foreground)]"}`}
        />
      </span>
      {query.isError ? (
        <span>Online count unavailable</span>
      ) : visitors === undefined ? (
        <span className="bg-hover h-4 w-24 animate-pulse rounded-md" />
      ) : (
        <span>
          <span className="text-foreground font-medium tabular-nums">
            {formatFullCount(visitors)}
          </span>{" "}
          {visitors === 1 ? "visitor" : "visitors"} online now
        </span>
      )}
    </div>
  );
}
