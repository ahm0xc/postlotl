import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { formatCount, formatFullCount } from "~/lib/analytics-format";
import { shortVisitorId } from "~/lib/person-identity";
import type { AnonymousRow, IdentifiedPersonRow } from "~/server/analytics/people-list";

import { formatCountry, formatDevice } from "./people-format";
import { PersonTime } from "./person-time";

type Column<Row> = {
  key: string;
  label: string;
  align?: "right";
  className?: string;
  cell: (row: Row) => ReactNode;
};

const headerClass = "text-micro text-muted-foreground px-3 py-2 font-normal whitespace-nowrap";
const cellClass = "text-body px-3 py-2.5 align-middle";

function Count({ value }: { value: number }) {
  return <span title={formatFullCount(value)}>{formatCount(value)}</span>;
}

function Location({ row }: { row: AnonymousRow | IdentifiedPersonRow }) {
  const country = formatCountry(row.country);
  const device = formatDevice(row);

  if (!country && !device) {
    return <span className="text-muted-foreground">–</span>;
  }

  return (
    <span className="grid min-w-0">
      <span className="truncate">{country ?? "Unknown country"}</span>
      {device ? (
        <span className="text-caption text-muted-foreground truncate">{device}</span>
      ) : null}
    </span>
  );
}

type DataTableProps<Row> = {
  label: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
};

function DataTable<Row>({ label, columns, rows, rowKey }: DataTableProps<Row>) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[20rem] table-fixed border-collapse" aria-label={label}>
        <thead>
          <tr className="border-border border-b">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={`${headerClass} ${column.align === "right" ? "text-right" : "text-left"} ${column.className ?? ""}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="border-border hover:bg-hover border-b transition-colors duration-80 last:border-b-0"
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={`${cellClass} ${column.align === "right" ? "text-right tabular-nums" : ""} ${column.className ?? ""}`}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type TableProps<Row> = {
  slug: string;
  rows: Row[];
  timeZone: string | null;
};

export function IdentifiedPeopleTable({ slug, rows, timeZone }: TableProps<IdentifiedPersonRow>) {
  const columns: Column<IdentifiedPersonRow>[] = [
    {
      key: "person",
      label: "Person",
      className: "w-[45%] sm:w-[34%]",
      cell: (row) => {
        const primary = row.name ?? row.email ?? row.distinctId;
        const secondary = [
          row.name ? row.email : null,
          primary === row.distinctId ? null : row.distinctId,
        ]
          .filter(Boolean)
          .join(" · ");

        return (
          <Link
            to="/project/$projectSlug/people/$distinctId"
            params={{ projectSlug: slug, distinctId: row.distinctId }}
            className="grid min-w-0 rounded-sm outline-offset-2"
          >
            <span className="truncate font-medium" title={primary}>
              {primary}
            </span>
            {secondary ? (
              <span className="text-caption text-muted-foreground truncate" title={secondary}>
                {secondary}
              </span>
            ) : null}
          </Link>
        );
      },
    },
    {
      key: "last",
      label: "Last seen",
      cell: (row) => (
        <PersonTime instant={row.lastSeen} timeZone={timeZone} relative empty="No activity" />
      ),
    },
    {
      key: "first",
      label: "First seen",
      className: "hidden md:table-cell",
      cell: (row) => <PersonTime instant={row.firstSeen} timeZone={timeZone} />,
    },
    {
      key: "sessions",
      label: "Sessions",
      align: "right",
      className: "hidden sm:table-cell w-20",
      cell: (row) => <Count value={row.sessions} />,
    },
    {
      key: "pageviews",
      label: "Pageviews",
      align: "right",
      className: "hidden sm:table-cell w-24",
      cell: (row) => <Count value={row.pageviews} />,
    },
    {
      key: "events",
      label: "Events",
      align: "right",
      className: "w-20",
      cell: (row) => <Count value={row.events} />,
    },
    {
      key: "location",
      label: "Last location",
      className: "hidden lg:table-cell",
      cell: (row) => <Location row={row} />,
    },
  ];

  return (
    <DataTable
      label="Identified people"
      columns={columns}
      rows={rows}
      rowKey={(row) => row.distinctId}
    />
  );
}

export function AnonymousVisitorsTable({ slug, rows, timeZone }: TableProps<AnonymousRow>) {
  const columns: Column<AnonymousRow>[] = [
    {
      key: "visitor",
      label: "Visitor",
      className: "w-[40%] sm:w-[24%]",
      cell: (row) => (
        <Link
          to="/project/$projectSlug/people/visitors/$visitorId"
          params={{ projectSlug: slug, visitorId: row.visitorId }}
          className="block truncate rounded-sm font-mono outline-offset-2"
          title={row.visitorId}
        >
          {shortVisitorId(row.visitorId)}
        </Link>
      ),
    },
    {
      key: "last",
      label: "Last seen",
      cell: (row) => <PersonTime instant={row.lastSeen} timeZone={timeZone} relative />,
    },
    {
      key: "first",
      label: "First seen",
      className: "hidden md:table-cell",
      cell: (row) => <PersonTime instant={row.firstSeen} timeZone={timeZone} />,
    },
    {
      key: "sessions",
      label: "Sessions",
      align: "right",
      className: "hidden sm:table-cell w-20",
      cell: (row) => <Count value={row.sessions} />,
    },
    {
      key: "pageviews",
      label: "Pageviews",
      align: "right",
      className: "w-24",
      cell: (row) => <Count value={row.pageviews} />,
    },
    {
      key: "location",
      label: "Location",
      className: "hidden lg:table-cell",
      cell: (row) => <Location row={row} />,
    },
  ];

  return (
    <DataTable
      label="Anonymous visitors"
      columns={columns}
      rows={rows}
      rowKey={(row) => row.visitorId}
    />
  );
}

export function PeopleTableSkeleton() {
  return (
    <div className="grid gap-1 p-1" aria-hidden>
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="bg-hover h-11 animate-pulse rounded-md" />
      ))}
    </div>
  );
}
