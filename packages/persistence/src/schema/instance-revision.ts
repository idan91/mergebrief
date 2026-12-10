// `instance_revision`: one row, the number every Instance settings save moves
// forward by one. A process compares it with the revision of its last reading
// to know whether to read again; the `id` check pins the table to one row.
import { sql } from "drizzle-orm";
import { bigint, boolean, check, pgTable } from "drizzle-orm/pg-core";

export const instanceRevision = pgTable(
  "instance_revision",
  {
    id: boolean("id").primaryKey().default(true),
    revision: bigint("revision", { mode: "bigint" }).notNull(),
  },
  (table) => [check("instance_revision_single_row", sql`${table.id}`)],
);
