import { ArrowDown, ArrowUp } from "@phosphor-icons/react/dist/ssr";

import { Badge } from "@/components/ui/badge";
import {
  computeChange,
  formatCount,
  formatDecimal,
  formatDuration,
  formatFullCount,
  formatPercent,
} from "~/lib/analytics-format";
import type { PeriodTotals } from "~/server/analytics/web-queries";

type StatDefinition = {
  key: keyof PeriodTotals;
  label: string;
  format: (value: number | null) => string;
  lowerIsBetter?: boolean;
};

const stats: StatDefinition[] = [
  { key: "visitors", label: "Unique visitors", format: (value) => formatCount(value ?? 0) },
  { key: "pageviews", label: "Pageviews", format: (value) => formatCount(value ?? 0) },
  { key: "sessions", label: "Sessions", format: (value) => formatCount(value ?? 0) },
  {
    key: "bounceRate",
    label: "Bounce rate",
    format: (value) => formatPercent(value),
    lowerIsBetter: true,
  },
  { key: "avgSessionDurationMs", label: "Session duration", format: formatDuration },
  { key: "viewsPerSession", label: "Views per session", format: (value) => formatDecimal(value) },
];

type StatTilesProps = {
  current: PeriodTotals | undefined;
  previous: PeriodTotals | undefined;
};

function ChangeBadge({
  current,
  previous,
  lowerIsBetter,
}: {
  current: number | null;
  previous: number | null;
  lowerIsBetter?: boolean;
}) {
  const change = computeChange(current, previous);

  if (!change) {
    return (
      <span className="text-caption text-muted-foreground" title="No data in the previous period">
        –
      </span>
    );
  }

  const improved = change.direction === "up" ? !lowerIsBetter : lowerIsBetter;
  const color = change.direction === "flat" ? "gray" : improved ? "green" : "red";
  const Icon = change.ratio >= 0 ? ArrowUp : ArrowDown;
  const percent = `${Math.abs(change.ratio * 100).toFixed(Math.abs(change.ratio) < 0.1 ? 1 : 0)}%`;

  return (
    <Badge
      size="compact"
      color={color}
      aria-label={`${change.ratio >= 0 ? "Up" : "Down"} ${percent} from the previous period`}
    >
      <span className="inline-flex items-center gap-0.5">
        {change.direction === "flat" ? null : <Icon size={10} weight="bold" aria-hidden />}
        {percent}
      </span>
    </Badge>
  );
}

export function StatTiles({ current, previous }: StatTilesProps) {
  return (
    <dl className="shadow-surface-1 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-[var(--border)] sm:grid-cols-3 xl:grid-cols-6">
      {stats.map((stat) => {
        const value = current ? current[stat.key] : undefined;
        const previousValue = previous ? previous[stat.key] : null;

        return (
          <div key={stat.key} className="bg-surface-2 grid min-w-0 gap-1.5 px-4 py-3">
            <dt className="text-caption text-muted-foreground truncate">{stat.label}</dt>
            <dd className="grid gap-1">
              {value === undefined ? (
                <span className="bg-hover block h-7 w-20 animate-pulse rounded-md" />
              ) : (
                <span
                  className="text-[length:var(--fs-display-compact)] leading-[var(--lh-display-compact)] font-medium tabular-nums"
                  title={
                    typeof value === "number" && stat.key !== "avgSessionDurationMs"
                      ? formatFullCount(Math.round(value * 100) / 100)
                      : undefined
                  }
                >
                  {stat.format(value)}
                </span>
              )}
              <span className="flex h-5 items-center gap-1.5">
                {value === undefined ? null : (
                  <>
                    <ChangeBadge
                      current={value}
                      previous={previousValue}
                      lowerIsBetter={stat.lowerIsBetter}
                    />
                    <span className="text-micro text-muted-foreground">
                      vs {stat.format(previousValue)}
                    </span>
                  </>
                )}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
