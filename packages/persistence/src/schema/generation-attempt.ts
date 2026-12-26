// `generation_attempt`: one row per claimed or paid run, the daily cap's
// counter; a run that made no model call keeps its row at 0 units. No
// foreign key to `generation`: purging a PR must not erase the day's spend.
// Rows hold ids, counts, timestamps, the settings revision the run read and
// the provider and model it generates on.
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { RepoId, ReviewerId } from "../types";
import { runModelColumns, tenantColumns } from "./columns";

export const generationAttempt = pgTable(
  "generation_attempt",
  {
    ...tenantColumns(),
    runId: uuid("run_id").notNull().unique("generation_attempt_run_id_key"),
    /** Loose numeric ref to the `generation` row, deliberately not an FK. */
    generationId: bigint("generation_id", { mode: "bigint" }).notNull(),
    /** The cap's day key: a unit claim after midnight moves it onto the claim's UTC day. */
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** When the attempt was recorded; nothing moves it, so it is the run's start to show. */
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** The cap units the run paid for: 1 for its claim, plus every later claim; 0 once a run that made no model call gives them back. */
    units: integer("units").notNull().default(1),
    partsDone: integer("parts_done").notNull().default(0),
    /** The detail calls the run's grouping planned, stored and fresh alike; null before the grouping call. */
    partsTotal: integer("parts_total"),
    /** The Instance settings revision the run read at its claim or charge; null on a row recorded before the column. */
    settingsRevision: bigint("settings_revision", { mode: "bigint" }),
    // Reservations live as long as the Started run even if its PR is purged.
    combinedRepoId: bigint("combined_repo_id", {
      mode: "bigint",
    }).$type<RepoId>(),
    combinedPrNumber: integer("combined_pr_number"),
    combinedReviewerId: bigint("combined_reviewer_id", {
      mode: "bigint",
    }).$type<ReviewerId>(),
    combinedTokens: bigint("combined_tokens", { mode: "bigint" }),
    combinedMicros: bigint("combined_micros", { mode: "bigint" }),
    ...runModelColumns(),
  },
  (table) => [
    index("generation_attempt_started_at_idx").on(table.startedAt),
    check("generation_attempt_units_check", sql`${table.units} >= 0`),
    check("generation_attempt_parts_done_check", sql`${table.partsDone} >= 0`),
    check(
      "generation_attempt_parts_total_check",
      sql`${table.partsTotal} is null or ${table.partsTotal} >= 0`,
    ),
  ],
);
