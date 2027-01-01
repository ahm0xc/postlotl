import { type DuckDBConnection, type DuckDBValue, timestampTZValue } from "@duckdb/node-api";

export const PERSON_VISITOR_TABLE = "person_visitor";

export type PersonVisitorLink = {
  projectId: string;
  visitorId: string;
  distinctId: string;
  personId: string | null;
  linkedAt: number;
};

const COLUMNS_PER_LINK = 5;
const LINKS_PER_STATEMENT = 500;

const optionalString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

export const identifyLinkFrom = (payload: unknown): PersonVisitorLink | null => {
  const event = payload as Record<string, unknown>;

  if (event.type !== "identify") {
    return null;
  }

  const distinctId = optionalString(event.distinctId);

  if (!distinctId) {
    return null;
  }

  return {
    projectId: event.projectId as string,
    visitorId: event.visitorId as string,
    distinctId,
    personId: optionalString(event.personId),
    linkedAt: event.occurredAt as number,
  };
};

export const keepLatestLink = (
  latest: Map<string, PersonVisitorLink>,
  link: PersonVisitorLink,
): void => {
  latest.set(JSON.stringify([link.projectId, link.visitorId]), link);
};

const upsertChunk = async (
  duckdb: DuckDBConnection,
  links: readonly PersonVisitorLink[],
): Promise<void> => {
  const placeholders = links
    .map((_link, index) => {
      const offset = index * COLUMNS_PER_LINK;
      const columns = Array.from(
        { length: COLUMNS_PER_LINK },
        (_column, column) => `$${offset + column + 1}`,
      );
      return `(${columns.join(", ")})`;
    })
    .join(", ");
  const params: DuckDBValue[] = links.flatMap((link) => [
    link.projectId,
    link.visitorId,
    link.distinctId,
    link.personId,
    timestampTZValue(BigInt(link.linkedAt) * 1000n),
  ]);

  await duckdb.run(
    `INSERT INTO ${PERSON_VISITOR_TABLE} (project_id, visitor_id, distinct_id, person_id, linked_at)
     VALUES ${placeholders}
     ON CONFLICT (project_id, visitor_id) DO UPDATE SET
       distinct_id = excluded.distinct_id,
       person_id = excluded.person_id,
       linked_at = excluded.linked_at`,
    params,
  );
};

export const upsertPersonVisitorLinks = async (
  duckdb: DuckDBConnection,
  links: readonly PersonVisitorLink[],
): Promise<void> => {
  for (let start = 0; start < links.length; start += LINKS_PER_STATEMENT) {
    await upsertChunk(duckdb, links.slice(start, start + LINKS_PER_STATEMENT));
  }
};
