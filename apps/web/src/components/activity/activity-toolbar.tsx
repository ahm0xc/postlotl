import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownContent,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/dropdown";
import { Input } from "@/components/ui/input";
import { MenuItem } from "@/components/ui/menu-item";
import { useIcons } from "@/lib/icon-context";
import {
  type ActivityEventType,
  activityEventTypes,
  defaultActivityEventTypes,
} from "~/server/analytics/activity-query";

import { eventTypeLabels } from "./event-format";

const TEXT_COMMIT_DELAY_MS = 350;

const sameTypes = (a: readonly ActivityEventType[], b: readonly ActivityEventType[]) =>
  a.length === b.length && a.every((type) => b.includes(type));

type EventTypePickerProps = {
  value: readonly ActivityEventType[] | undefined;
  onChange: (types: ActivityEventType[] | undefined) => void;
};

export function EventTypePicker({ value, onChange }: EventTypePickerProps) {
  const icons = useIcons();
  const selected = value ?? defaultActivityEventTypes;
  const checkedIndices = activityEventTypes.flatMap((type, index) =>
    selected.includes(type) ? [index] : [],
  );
  const label =
    value === undefined
      ? "All except heatmaps"
      : selected.length === 1
        ? eventTypeLabels[selected[0]!]
        : `${selected.length} event types`;

  function toggle(type: ActivityEventType) {
    const next = selected.includes(type)
      ? selected.filter((candidate) => candidate !== type)
      : activityEventTypes.filter(
          (candidate) => candidate === type || selected.includes(candidate),
        );

    if (next.length === 0) {
      return;
    }

    onChange(sameTypes(next, defaultActivityEventTypes) ? undefined : next);
  }

  return (
    <DropdownMenu size="compact">
      <DropdownTrigger
        render={
          <Button
            variant="secondary"
            size="compact"
            trailingIcon={icons["chevron-down"]}
            aria-label={`Event types: ${label}`}
          >
            {label}
          </Button>
        }
      />
      <DropdownContent align="start" sideOffset={6} checkedIndices={checkedIndices}>
        {activityEventTypes.map((type, index) => (
          <MenuItem
            key={type}
            index={index}
            label={eventTypeLabels[type]}
            checked={selected.includes(type)}
            onSelect={() => toggle(type)}
          />
        ))}
        <DropdownSeparator />
        <MenuItem
          index={activityEventTypes.length}
          label="Reset to default"
          disabled={value === undefined}
          onSelect={() => onChange(undefined)}
        />
      </DropdownContent>
    </DropdownMenu>
  );
}

type TextFilterInputProps = {
  label: string;
  placeholder: string;
  value: string | undefined;
  onCommit: (value: string | undefined) => void;
  className?: string;
  icon?: boolean;
};

export function TextFilterInput({
  label,
  placeholder,
  value,
  onCommit,
  className,
  icon = false,
}: TextFilterInputProps) {
  const [draft, setDraft] = useState(value ?? "");
  const [committed, setCommitted] = useState(value);

  if (committed !== value) {
    setCommitted(value);
    setDraft(value ?? "");
  }

  useEffect(() => {
    const next = draft.trim() || undefined;

    if (next === value) {
      return;
    }

    const timer = setTimeout(() => onCommit(next), TEXT_COMMIT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, value, onCommit]);

  return (
    <div className={`relative ${className ?? ""}`}>
      {icon ? (
        <MagnifyingGlass
          aria-hidden
          size={14}
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"
        />
      ) : null}
      <Input
        type="search"
        size="compact"
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        maxLength={512}
        className={icon ? "pl-8" : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            onCommit(draft.trim() || undefined);
          }
        }}
      />
    </div>
  );
}
