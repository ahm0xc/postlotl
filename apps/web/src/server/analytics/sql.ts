import { type DuckDBValue, timestampTZValue } from "@duckdb/node-api";

export type SqlParams = {
  add: (value: DuckDBValue) => string;
  values: Record<string, DuckDBValue>;
};

export const createSqlParams = (): SqlParams => {
  const values: Record<string, DuckDBValue> = {};
  let index = 0;

  return {
    values,
    add: (value) => {
      index += 1;
      const name = `p${index}`;
      values[name] = value;
      return `$${name}`;
    },
  };
};

export const timestampParam = (instant: number): DuckDBValue =>
  timestampTZValue(BigInt(Math.trunc(instant)) * 1000n);

export type AnalyticsRunner = <Row extends Record<string, unknown>>(
  sql: string,
  params: Record<string, DuckDBValue>,
) => Promise<Row[]>;

export const toNumber = (value: unknown): number => {
  if (typeof value === "bigint") {
    return Number(value);
  }

  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};
