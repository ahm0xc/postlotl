import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { surfaceClasses } from "@/lib/surface-classes";
import { formatCount, formatFullCount } from "~/lib/analytics-format";
import type { FilterKey } from "~/server/analytics/filters";

import { filterLabels, formatFilterValue } from "./filter-labels";

export type BreakdownItem = {
  value: string | null;
  visitors: number;
  count: number;
};

export type BreakdownTab = {
  key: FilterKey;
  label: string;
  countLabel?: string;
};

type BreakdownPanelProps = {
  title: string;
  tabs: BreakdownTab[];
  rowsFor: (key: FilterKey) => BreakdownItem[] | undefined;
  totalVisitors: number;
  loading: boolean;
  activeFilters: Partial<Record<FilterKey, string>>;
  onSelect: (key: FilterKey, value: string | null) => void;
};

const SKELETON_ROWS = 5;

export function BreakdownPanel({
  title,
  tabs,
  rowsFor,
  totalVisitors,
  loading,
  activeFilters,
  onSelect,
}: BreakdownPanelProps) {
  const [tabKey, setTabKey] = useState<FilterKey>(tabs[0]!.key);
  const tab = tabs.find((candidate) => candidate.key === tabKey) ?? tabs[0]!;
  const rows = rowsFor(tab.key) ?? [];
  const headingId = `breakdown-${tabs[0]!.key}`;

  return (
    <Card className={surfaceClasses(2, 1)} aria-labelledby={headingId}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle id={headingId}>{title}</CardTitle>
        {tabs.length > 1 ? (
          <div role="group" aria-label={`${title} breakdown`} className="flex flex-wrap gap-1">
            {tabs.map((candidate) => (
              <Button
                key={candidate.key}
                size="compact"
                variant={candidate.key === tab.key ? "secondary" : "ghost"}
                aria-pressed={candidate.key === tab.key}
                onClick={() => setTabKey(candidate.key)}
              >
                {candidate.label}
              </Button>
            ))}
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="text-micro text-muted-foreground flex justify-between px-2 pb-1.5">
          <span>{filterLabels[tab.key]}</span>
          <span>{tab.countLabel ? `Visitors · ${tab.countLabel}` : "Visitors"}</span>
        </div>
        {loading && rows.length === 0 ? (
          <div className="grid gap-1" aria-hidden>
            {Array.from({ length: SKELETON_ROWS }, (_, index) => (
              <div key={index} className="bg-hover h-8 animate-pulse rounded-md" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="text-body text-muted-foreground px-2 py-6 text-center">
            No data for this range.
          </p>
        ) : (
          <ol className="grid gap-0.5">
            {rows.map((row) => {
              const label = formatFilterValue(tab.key, row.value);
              const share = totalVisitors > 0 ? row.visitors / totalVisitors : 0;
              const active = activeFilters[tab.key] === (row.value ?? "");

              return (
                <li key={row.value ?? "__none"}>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={`Filter by ${filterLabels[tab.key]} ${label}: ${formatFullCount(row.visitors)} visitors`}
                    className="group hover:bg-hover relative flex h-8 w-full cursor-pointer items-center justify-between gap-3 overflow-hidden rounded-md px-2 text-left transition-colors duration-80"
                    onClick={() => onSelect(tab.key, row.value)}
                  >
                    <span
                      aria-hidden
                      className="absolute inset-y-0.5 left-0 rounded-md bg-[color-mix(in_oklab,var(--chart-visitors)_14%,transparent)] [--chart-visitors:#257de0] dark:bg-[color-mix(in_oklab,var(--chart-visitors)_22%,transparent)] dark:[--chart-visitors:#338ced]"
                      style={{ width: `${Math.max(share * 100, 0.5)}%` }}
                    />
                    <span
                      className={`text-body relative truncate ${active ? "font-medium" : ""}`}
                      title={label}
                    >
                      {label}
                    </span>
                    <span className="text-body relative shrink-0 tabular-nums">
                      {formatCount(row.visitors)}
                      {tab.countLabel ? (
                        <span className="text-muted-foreground"> · {formatCount(row.count)}</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
