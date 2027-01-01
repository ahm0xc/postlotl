import {
  type DuckDBConnection,
  type DuckDBType,
  DuckDBTypeId,
  type DuckDBValue,
  timestampTZValue,
  uuidValue,
} from "@duckdb/node-api";

export const EVENTS_TABLE = "events";

type EventColumn = {
  name: string;
  field: string;
  type: DuckDBType;
  nullable: boolean;
};

export type EventRowEncoder = {
  types: DuckDBType[];
  encode: (payload: unknown) => DuckDBValue[];
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const integerRanges: Partial<Record<DuckDBTypeId, [number, number]>> = {
  [DuckDBTypeId.UTINYINT]: [0, 255],
  [DuckDBTypeId.SMALLINT]: [-32_768, 32_767],
  [DuckDBTypeId.INTEGER]: [-2_147_483_648, 2_147_483_647],
  [DuckDBTypeId.BIGINT]: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
};

const snakeToCamel = (name: string): string =>
  name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

const encodeValue = (column: EventColumn, value: unknown): DuckDBValue => {
  if (value === null || value === undefined) {
    if (!column.nullable) {
      throw new Error(`missing required field ${column.field}`);
    }

    return null;
  }

  const fail = (): never => {
    throw new Error(`invalid ${column.type.toString()} for ${column.field}`);
  };

  if (column.type.alias === "JSON") {
    return typeof value === "object" ? JSON.stringify(value) : fail();
  }

  const typeId = column.type.typeId;
  const integerRange = integerRanges[typeId];

  if (integerRange) {
    return Number.isInteger(value) &&
      (value as number) >= integerRange[0] &&
      (value as number) <= integerRange[1]
      ? typeId === DuckDBTypeId.BIGINT
        ? BigInt(value as number)
        : (value as number)
      : fail();
  }

  switch (typeId) {
    case DuckDBTypeId.VARCHAR:
      return typeof value === "string" ? value : fail();
    case DuckDBTypeId.DOUBLE:
      return typeof value === "number" && Number.isFinite(value) ? value : fail();
    case DuckDBTypeId.UUID:
      return typeof value === "string" && UUID_PATTERN.test(value)
        ? uuidValue(BigInt(`0x${value.replaceAll("-", "")}`))
        : fail();
    case DuckDBTypeId.TIMESTAMP_TZ:
      return Number.isSafeInteger(value)
        ? timestampTZValue(BigInt(value as number) * 1000n)
        : fail();
    default:
      throw new Error(`unsupported column type ${column.type.toString()} for ${column.name}`);
  }
};

export const createEventRowEncoder = async (
  connection: DuckDBConnection,
): Promise<EventRowEncoder> => {
  const shape = await connection.run(`SELECT * FROM ${EVENTS_TABLE} LIMIT 0`);
  const nullability = await connection.runAndReadAll(
    "SELECT column_name, is_nullable FROM duckdb_columns() WHERE schema_name = 'main' AND table_name = $table",
    { table: EVENTS_TABLE },
  );
  const nullableByName = new Map(
    nullability.getRowsJS().map(([name, nullable]) => [name as string, nullable as boolean]),
  );
  const types = shape.columnTypes();
  const columns: EventColumn[] = shape.columnNames().map((name, index) => ({
    name,
    field: snakeToCamel(name),
    type: types[index]!,
    nullable: nullableByName.get(name) ?? true,
  }));

  return {
    types,
    encode: (payload) => {
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error("payload is not an object");
      }

      const event = payload as Record<string, unknown>;

      return columns.map((column) => encodeValue(column, event[column.field]));
    },
  };
};
