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

export const reviewPlan = pgTable(
  "review_plan",
  {
    ...tenantColumns(),
    reviewSessionId: bigint("review_session_id", { mode: "bigint" })
      .$type<ReviewSessionId>()
      .notNull()
      .references(() => reviewSession.id, { onDelete: "cascade" }),
    planId: text("plan_id").notNull(),
    version: integer("version").notNull(),
    bodyVersion: bodyVersionColumn(),
    // A clear retains the ID and version to reject a delayed creation.
    body: jsonDocument("body"),
    ...stampColumns(),
  },
  (table) => [
    unique("review_plan_natural_key").on(table.reviewSessionId, table.planId),
    check("review_plan_version_check", sql`${table.version} > 0`),
    check("review_plan_body_check", isJsonObject(table.body)),
  ],
);
