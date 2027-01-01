import { X } from "@phosphor-icons/react/dist/ssr";

import { Button } from "@/components/ui/button";
import { type AnalyticsFilters, activeFilters, type FilterKey } from "~/server/analytics/filters";

import { filterLabels, formatFilterValue } from "./filter-labels";

type FilterChipsProps = {
  filters: AnalyticsFilters;
  onRemove: (key: FilterKey) => void;
  onClear: () => void;
};

export function FilterChips({ filters, onRemove, onClear }: FilterChipsProps) {
  const active = activeFilters(filters);

  if (active.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
      {active.map(([key, value]) => (
        <li key={key}>
          <span className="bg-hover text-caption inline-flex h-7 max-w-80 items-center gap-1.5 rounded-full pr-1 pl-3">
            <span className="text-muted-foreground shrink-0">{filterLabels[key]} is</span>
            <span className="truncate">{formatFilterValue(key, value)}</span>
            <button
              type="button"
              aria-label={`Remove ${filterLabels[key]} filter`}
              className="text-muted-foreground hover:bg-active hover:text-foreground flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-80"
              onClick={() => onRemove(key)}
            >
              <X size={12} weight="bold" />
            </button>
          </span>
        </li>
      ))}
      {active.length > 1 ? (
        <li>
          <Button variant="ghost" size="compact" onClick={onClear}>
            Clear all
          </Button>
        </li>
      ) : null}
    </ul>
  );
}
