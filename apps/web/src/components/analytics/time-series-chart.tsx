import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { formatBucketLabel, formatFullCount, isMidnightBucket } from "~/lib/analytics-format";

export type ChartSeries<Key extends string> = {
  key: Key;
  label: string;
  colorVar: string;
  area?: boolean;
};

export type ChartPoint<Key extends string> = { bucket: string } & Record<Key, number>;

type TimeSeriesChartProps<Key extends string> = {
  label: string;
  series: ChartSeries<Key>[];
  points: ChartPoint<Key>[];
  height?: number;
};

const MARGIN = { top: 12, right: 12, bottom: 28, left: 44 };
const Y_TICKS = 4;
const TOOLTIP_WIDTH = 168;
const TOOLTIP_GAP = 12;

const niceMax = (value: number): number => {
  if (value <= Y_TICKS) {
    return Y_TICKS;
  }

  const rawStep = value / Y_TICKS;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((s) => s >= rawStep)!;

  return step * Y_TICKS;
};

const compactTick = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const useElementWidth = (fallback: number) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const element = ref.current;

    if (!element) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setWidth(Math.max(240, Math.floor(entry.contentRect.width)));
      }
    });
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
};

const axisLabel = (bucket: string, index: number, points: { bucket: string }[]) => {
  const hourly = bucket.includes("T");
  const previous = points[index - 1]?.bucket;
  const newDay = hourly && (isMidnightBucket(bucket) || (index === 0 && points.length > 24));

  if (hourly && newDay) {
    return formatBucketLabel(bucket.slice(0, 10));
  }

  if (!hourly && previous && previous.slice(0, 4) !== bucket.slice(0, 4)) {
    return formatBucketLabel(bucket, "full");
  }

  return formatBucketLabel(bucket);
};

export function TimeSeriesChart<Key extends string>({
  label,
  series,
  points,
  height = 240,
}: TimeSeriesChartProps<Key>) {
  const [containerRef, width] = useElementWidth(720);
  const [active, setActive] = useState<number | null>(null);
  const descriptionId = useId();
  const innerWidth = width - MARGIN.left - MARGIN.right;
  const innerHeight = height - MARGIN.top - MARGIN.bottom;

  const maxValue = useMemo(
    () => niceMax(Math.max(0, ...points.flatMap((point) => series.map((s) => point[s.key])))),
    [points, series],
  );

  const x = (index: number) =>
    MARGIN.left +
    (points.length <= 1 ? innerWidth / 2 : (index * innerWidth) / (points.length - 1));
  const y = (value: number) => MARGIN.top + innerHeight - (value / maxValue) * innerHeight;

  const paths = series.map((s) => {
    const line = points
      .map((point, index) => `${index === 0 ? "M" : "L"}${x(index)},${y(point[s.key])}`)
      .join("");
    const area =
      s.area && points.length > 0
        ? `${line}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`
        : null;
    return { series: s, line, area };
  });

  const labelEvery = Math.max(
    1,
    Math.ceil(points.length / Math.max(2, Math.floor(innerWidth / 90))),
  );
  const xLabels = points
    .map((point, index) => ({ index, bucket: point.bucket }))
    .filter(({ index }) => index % labelEvery === 0);

  const indexFromPointer = (event: PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    return Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1))));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (points.length === 0) {
      return;
    }

    const current = active ?? points.length - 1;
    const moves: Record<string, number> = {
      ArrowLeft: Math.max(0, current - 1),
      ArrowRight: Math.min(points.length - 1, current + 1),
      Home: 0,
      End: points.length - 1,
    };

    if (event.key in moves) {
      event.preventDefault();
      setActive(moves[event.key]!);
    } else if (event.key === "Escape") {
      setActive(null);
    }
  };

  const activePoint = active === null ? null : points[active];
  const tooltipLeft = active === null ? 0 : x(active);
  const tooltipX =
    tooltipLeft + TOOLTIP_GAP + TOOLTIP_WIDTH <= width
      ? tooltipLeft + TOOLTIP_GAP
      : Math.max(0, tooltipLeft - TOOLTIP_GAP - TOOLTIP_WIDTH);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      <ul className="text-caption text-muted-foreground flex flex-wrap gap-4" aria-hidden>
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 rounded-full" style={{ background: `var(${s.colorVar})` }} />
            {s.label}
          </li>
        ))}
      </ul>
      <div
        ref={containerRef}
        role="group"
        tabIndex={0}
        aria-label={`${label}. Use the left and right arrow keys to read each point.`}
        aria-describedby={descriptionId}
        className="relative w-full min-w-0 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]"
        onKeyDown={onKeyDown}
        onFocus={() =>
          setActive((current) => current ?? (points.length > 0 ? points.length - 1 : null))
        }
        onBlur={() => setActive(null)}
      >
        <svg width={width} height={height} className="block overflow-visible" aria-hidden>
          {Array.from({ length: Y_TICKS + 1 }, (_, tick) => {
            const value = (maxValue / Y_TICKS) * tick;
            return (
              <g key={tick}>
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y(value)}
                  y2={y(value)}
                  className={tick === 0 ? "stroke-border" : "stroke-border/60"}
                  strokeDasharray={tick === 0 ? undefined : "2 4"}
                />
                <text
                  x={MARGIN.left - 8}
                  y={y(value)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {compactTick.format(value)}
                </text>
              </g>
            );
          })}
          {xLabels.map(({ index, bucket }) => (
            <text
              key={bucket}
              x={x(index)}
              y={height - 8}
              textAnchor={
                points.length <= 1
                  ? "middle"
                  : index === 0
                    ? "start"
                    : index === points.length - 1
                      ? "end"
                      : "middle"
              }
              className="fill-muted-foreground text-[11px]"
            >
              {axisLabel(bucket, index, points)}
            </text>
          ))}
          {paths.map(({ series: s, area }) =>
            area ? (
              <path
                key={`${s.key}-area`}
                d={area}
                style={{ fill: `color-mix(in oklab, var(${s.colorVar}) 14%, transparent)` }}
              />
            ) : null,
          )}
          {paths.map(({ series: s, line }) => (
            <path
              key={s.key}
              d={line}
              fill="none"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              style={{ stroke: `var(${s.colorVar})` }}
            />
          ))}
          {activePoint && active !== null ? (
            <g>
              <line
                x1={x(active)}
                x2={x(active)}
                y1={MARGIN.top}
                y2={MARGIN.top + innerHeight}
                className="stroke-foreground/30"
              />
              {series.map((s) => (
                <circle
                  key={s.key}
                  cx={x(active)}
                  cy={y(activePoint[s.key])}
                  r={4}
                  strokeWidth={2}
                  className="stroke-background"
                  style={{ fill: `var(${s.colorVar})` }}
                />
              ))}
            </g>
          ) : null}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={innerWidth}
            height={innerHeight}
            fill="transparent"
            onPointerMove={(event) => setActive(indexFromPointer(event))}
            onPointerLeave={() => setActive(null)}
          />
        </svg>
        {activePoint ? (
          <div
            className="bg-popover text-popover-foreground shadow-surface-4 pointer-events-none absolute top-2 z-10 grid gap-1 rounded-lg px-3 py-2"
            style={{ left: tooltipX, width: TOOLTIP_WIDTH }}
          >
            <span className="text-caption text-muted-foreground">
              {formatBucketLabel(activePoint.bucket, "full")}
            </span>
            {series.map((s) => (
              <span key={s.key} className="text-body flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-0.5 w-3 rounded-full"
                    style={{ background: `var(${s.colorVar})` }}
                  />
                  {s.label}
                </span>
                <span className="font-medium tabular-nums">
                  {formatFullCount(activePoint[s.key])}
                </span>
              </span>
            ))}
          </div>
        ) : null}
        <p id={descriptionId} className="sr-only" aria-live="polite">
          {activePoint
            ? `${formatBucketLabel(activePoint.bucket, "full")}: ${series
                .map((s) => `${formatFullCount(activePoint[s.key])} ${s.label.toLowerCase()}`)
                .join(", ")}`
            : ""}
        </p>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Time</th>
            {series.map((s) => (
              <th key={s.key} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.bucket}>
              <th scope="row">{formatBucketLabel(point.bucket, "full")}</th>
              {series.map((s) => (
                <td key={s.key}>{point[s.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
