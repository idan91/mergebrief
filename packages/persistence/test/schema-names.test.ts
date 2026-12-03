// Postgres names are snake_case and the TypeScript side is camelCase, read
// from every table the schema barrel exports, so a new table is covered too.
import { getTableColumns, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;
const SCHEMA_TABLES_FLOOR = 25;

interface NamedIdentifier {
  readonly kind: string;
  readonly name: string;
}

async function readSchemaTables(): Promise<PgTable[]> {
  const schema: Record<string, unknown> = await import("../src/schema");
  return Object.values(schema).filter((value): value is PgTable =>
    is(value, PgTable),
  );
}

interface DeclaredIdentifier {
  readonly kind: string;
  readonly name: string | undefined;
}

/** An unnamed index or unique gets a name drizzle-kit builds from its column names. */
function isNamed(
  identifier: DeclaredIdentifier,
): identifier is NamedIdentifier {
  return identifier.name !== undefined;
}

function listDatabaseIdentifiers(table: PgTable): NamedIdentifier[] {
  const config = getTableConfig(table);
  const declared: DeclaredIdentifier[] = [
    { kind: "table", name: config.name },
    ...config.columns.map((column) => ({ kind: "column", name: column.name })),
    ...config.indexes.map((index) => ({
      kind: "index",
      name: index.config.name,
    })),
    ...config.foreignKeys.map((key) => ({
      kind: "foreign key",
      name: key.getName(),
    })),
    ...config.primaryKeys.map((key) => ({
      kind: "primary key",
      name: key.getName(),
    })),
    ...config.uniqueConstraints.map((unique) => ({
      kind: "unique",
      name: unique.getName(),
    })),
    ...config.checks.map((check) => ({ kind: "check", name: check.name })),
  ];

  return declared.filter(isNamed).map((identifier) => ({
    kind: `${config.name} ${identifier.kind}`,
    name: identifier.name,
  }));
}

function formatIdentifier(identifier: NamedIdentifier): string {
  return `${identifier.kind}: ${identifier.name}`;
}

describe("schema identifiers", () => {
  it("names every table, column, index and constraint in snake_case", async () => {
    const tables = await readSchemaTables();
    const offCase = tables
      .flatMap(listDatabaseIdentifiers)
      .filter((identifier) => !SNAKE_CASE.test(identifier.name))
      .map(formatIdentifier);

    expect(tables.length).toBeGreaterThanOrEqual(SCHEMA_TABLES_FLOOR);
    expect(offCase).toEqual([]);
  });

  it("names every row property in camelCase", async () => {
    const tables = await readSchemaTables();
    const offCase = tables
      .flatMap((table) =>
        Object.keys(getTableColumns(table)).map((property) => ({
          kind: `${getTableConfig(table).name} property`,
          name: property,
        })),
      )
      .filter((identifier) => !CAMEL_CASE.test(identifier.name))
      .map(formatIdentifier);

    expect(offCase).toEqual([]);
  });
});
