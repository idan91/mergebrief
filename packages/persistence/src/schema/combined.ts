import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  CombinedAttemptStates,
  type CombinedAttemptState,
} from "types/combined";
import {
  CombinedOrigins,
  type BriefRowId,
  type CombinedOrigin,
  type PullRequestRowId,
  type ReviewerId,
} from "../types";
import { brief } from "./brief";
import { isJsonObject, isNullOnlyWhere, isOneOf } from "./checks";
import {
  artifactColumns,
  bodyVersionColumn,
  jsonDocument,
  stampColumns,
  tenantColumns,
} from "./columns";
import { pullRequest } from "./pull-request";

function revisionColumns() {
  return {
    ...tenantColumns(),
    pullRequestId: bigint("pull_request_id", { mode: "bigint" })
      .$type<PullRequestRowId>()
      .notNull()
      .references(() => pullRequest.id, { onDelete: "cascade" }),
    briefId: bigint("brief_id", { mode: "bigint" })
      .$type<BriefRowId>()
      .notNull()
      .references(() => brief.id, { onDelete: "cascade" }),
  };
}

export const combinedObservation = pgTable(
  "combined_observation",
  {
    ...revisionColumns(),
    sourceKey: text("source_key").notNull(),
    sourceVersion: text("source_version").notNull(),
    ...artifactColumns(),
  },
  (table) => [
    index("combined_observation_pr_idx").on(table.pullRequestId),
    uniqueIndex("combined_observation_version_idx").on(
      table.briefId,
      table.sourceKey,
      table.sourceVersion,
    ),
    check("combined_observation_body_check", isJsonObject(table.body)),
  ],
);

const ACTIVE_STATES = [
  CombinedAttemptStates.WAITING,
  CombinedAttemptStates.DISPATCHING,
  CombinedAttemptStates.VALIDATING,
  CombinedAttemptStates.UNCERTAIN,
];

export const combinedAttempt = pgTable(
  "combined_attempt",
  {
    ...revisionColumns(),
    ...stampColumns(),
    requestKey: text("request_key").notNull(),
    origin: text("origin")
      .$type<CombinedOrigin>()
      .notNull()
      .default(CombinedOrigins.REVIEWER),
    reviewerId: bigint("reviewer_id", {
      mode: "bigint",
    }).$type<ReviewerId>(),
    state: text("state").$type<CombinedAttemptState>().notNull(),
    inputs: jsonDocument("inputs").notNull(),
    runId: uuid("run_id").unique(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failure: text("failure"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
  },
  (table) => [
    index("combined_attempt_pr_idx").on(table.pullRequestId),
    index("combined_attempt_revision_idx").on(table.briefId, table.id),
    uniqueIndex("combined_attempt_active_idx")
      .on(table.briefId, table.requestKey)
      .where(isOneOf(table.state, ACTIVE_STATES)),
    check(
      "combined_attempt_state_check",
      isOneOf(table.state, Object.values(CombinedAttemptStates)),
    ),
    check(
      "combined_attempt_origin_check",
      isOneOf(table.origin, Object.values(CombinedOrigins)),
    ),
    check(
      "combined_attempt_reviewer_check",
      isNullOnlyWhere(
        table.reviewerId,
        table.origin,
        CombinedOrigins.AUTOMATIC,
      ),
    ),
    check("combined_attempt_inputs_check", isJsonObject(table.inputs)),
  ],
);

export const combinedResult = pgTable(
  "combined_result",
  {
    ...revisionColumns(),
    attemptId: bigint("attempt_id", { mode: "bigint" })
      .notNull()
      .references(() => combinedAttempt.id, { onDelete: "cascade" }),
    bodyVersion: bodyVersionColumn(),
    ...artifactColumns(),
  },
  (table) => [
    uniqueIndex("combined_result_attempt_idx").on(table.attemptId),
    index("combined_result_pr_idx").on(table.pullRequestId, table.id),
    index("combined_result_revision_idx").on(table.briefId, table.id),
    check("combined_result_body_check", isJsonObject(table.body)),
  ],
);
