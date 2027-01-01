import { X } from "@phosphor-icons/react/dist/ssr";

import { Button } from "@/components/ui/button";
import { type AnalyticsFilters, activeFilters, type FilterKey } from "~/server/analytics/filters";

import { filterLabels, formatFilterValue } from "./filter-labels";

type FilterChipsProps = {
  filters: AnalyticsFilters;
  onRemove: (key: FilterKey) => void;
  onClear: () => void;
};

export type FilterChipItem<Key extends string> = {
  key: Key;
  label: string;
  value: string;
};

type FilterChipListProps<Key extends string> = {
  items: FilterChipItem<Key>[];
  onRemove: (key: Key) => void;
  onClear: () => void;
};

export function FilterChipList<Key extends string>({
  items,
  onRemove,
  onClear,
}: FilterChipListProps<Key>) {
  if (items.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
      {items.map(({ key, label, value }) => (
        <li key={key} className="min-w-0">
          <span className="bg-hover text-caption inline-flex h-7 max-w-80 items-center gap-1.5 rounded-full pr-1 pl-3">
            <span className="text-muted-foreground shrink-0">{label} is</span>
            <span className="truncate" title={value}>
              {value}
            </span>
            <button
              type="button"
              aria-label={`Remove ${label} filter`}
              className="text-muted-foreground hover:bg-active hover:text-foreground flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-80"
              onClick={() => onRemove(key)}
            >
              <X size={12} weight="bold" />
            </button>
          </span>
        </li>
      ))}
      {items.length > 1 ? (
        <li>
          <Button variant="ghost" size="compact" onClick={onClear}>
            Clear all
          </Button>
        </li>
      ) : null}
    </ul>
  );
}

export function FilterChips({ filters, onRemove, onClear }: FilterChipsProps) {
  return (
    <FilterChipList
      items={activeFilters(filters).map(([key, value]) => ({
        key,
        label: filterLabels[key],
        value: formatFilterValue(key, value),
      }))}
      onRemove={onRemove}
      onClear={onClear}
    />
  );
}
