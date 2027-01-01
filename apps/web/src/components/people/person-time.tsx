import { formatDateTime, formatRelative } from "./people-format";

type PersonTimeProps = {
  instant: number | null;
  timeZone: string | null;
  relative?: boolean;
  empty?: string;
};

export function PersonTime({ instant, timeZone, relative = false, empty = "–" }: PersonTimeProps) {
  if (instant === null) {
    return <span className="text-muted-foreground">{empty}</span>;
  }

  if (timeZone === null) {
    return (
      <span className="bg-hover inline-block h-4 w-20 animate-pulse rounded-sm align-middle" />
    );
  }

  const absolute = formatDateTime(instant, timeZone);

  return (
    <time dateTime={new Date(instant).toISOString()} title={`${absolute} (${timeZone})`}>
      {relative ? formatRelative(instant, Date.now()) : absolute}
    </time>
  );
}
