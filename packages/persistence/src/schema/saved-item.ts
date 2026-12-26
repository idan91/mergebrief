import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  integer,
  pgTable,
  text,
  unique,
} from "drizzle-orm/pg-core";
import type { ReviewSessionId } from "../types";
import { isJsonObject } from "./checks";
import {
  bodyVersionColumn,
  jsonDocument,
  stampColumns,
  tenantColumns,
} from "./columns";
import { reviewSession } from "./review-session";

export const savedItem = pgTable(
  "saved_item",
  {
    ...tenantColumns(),
    reviewSessionId: bigint("review_session_id", { mode: "bigint" })
      .$type<ReviewSessionId>()
      .notNull()
      .references(() => reviewSession.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    version: integer("version").notNull(),
    bodyVersion: bodyVersionColumn(),
    // A clear retains the ID and version to reject a delayed creation.
    body: jsonDocument("body"),
    ...stampColumns(),
  },
  (table) => [
    unique("saved_item_natural_key").on(table.reviewSessionId, table.itemId),
    check("saved_item_version_check", sql`${table.version} > 0`),
    check("saved_item_body_check", isJsonObject(table.body)),
  ],
);
