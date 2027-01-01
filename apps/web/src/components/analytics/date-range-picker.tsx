import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { type RangeInput, type RangePreset, rangePresets } from "~/server/analytics/range";
import { addLocalDays, formatLocalDate, localDateOf } from "~/server/analytics/timezone";

export const rangePresetLabels: Record<RangePreset, string> = {
  today: "Today",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  custom: "Custom range",
};

type DateRangePickerProps = {
  value: RangeInput;
  timeZone: string | null;
  onChange: (range: RangeInput) => void;
};

const defaultCustomRange = (timeZone: string | null) => {
  const today = localDateOf(Date.now(), timeZone ?? "UTC");
  return { from: formatLocalDate(addLocalDays(today, -6)), to: formatLocalDate(today) };
};

export function DateRangePicker({ value, timeZone, onChange }: DateRangePickerProps) {
  const [draft, setDraft] = useState(() =>
    value.preset === "custom" && value.from && value.to
      ? { from: value.from, to: value.to }
      : defaultCustomRange(timeZone),
  );

  function selectPreset(preset: string) {
    if (preset === "custom") {
      onChange({ preset: "custom", ...draft });
      return;
    }

    onChange({ preset: preset as RangePreset });
  }

  function updateDraft(next: { from: string; to: string }) {
    setDraft(next);

    if (next.from && next.to && next.from <= next.to) {
      onChange({ preset: "custom", ...next });
    }
  }

  const invalid = value.preset === "custom" && draft.from > draft.to;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={value.preset} onValueChange={selectPreset} size="compact">
        <SelectTrigger aria-label="Date range" className="w-44" />
        <SelectContent>
          {rangePresets.map((preset, index) => (
            <SelectItem key={preset} index={index} value={preset}>
              {rangePresetLabels[preset]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value.preset === "custom" ? (
        <div className="flex items-center gap-2">
          <Input
            type="date"
            size="compact"
            aria-label="From date"
            className="w-36"
            value={draft.from}
            max={draft.to}
            onChange={(event) => updateDraft({ ...draft, from: event.target.value })}
          />
          <span className="text-caption text-muted-foreground">to</span>
          <Input
            type="date"
            size="compact"
            aria-label="To date"
            className="w-36"
            value={draft.to}
            min={draft.from}
            aria-invalid={invalid || undefined}
            onChange={(event) => updateDraft({ ...draft, to: event.target.value })}
          />
        </div>
      ) : null}
    </div>
  );
}
