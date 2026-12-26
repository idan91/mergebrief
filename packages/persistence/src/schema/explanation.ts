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
  ExplanationAttemptStates,
  type ExplanationAttemptState,
} from "types/explanation";
import {
  ExplanationOrigins,
  type BriefRowId,
  type ExplanationOrigin,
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

export const explanationObservation = pgTable(
  "explanation_observation",
  {
    ...revisionColumns(),
    sourceKey: text("source_key").notNull(),
    sourceVersion: text("source_version").notNull(),
    ...artifactColumns(),
  },
  (table) => [
    index("explanation_observation_pr_idx").on(table.pullRequestId),
    uniqueIndex("explanation_observation_version_idx").on(
      table.briefId,
      table.sourceKey,
      table.sourceVersion,
    ),
    check("explanation_observation_body_check", isJsonObject(table.body)),
  ],
);

const ACTIVE_STATES = [
  ExplanationAttemptStates.WAITING,
  ExplanationAttemptStates.DISPATCHING,
  ExplanationAttemptStates.VALIDATING,
];

export const explanationAttempt = pgTable(
  "explanation_attempt",
  {
    ...revisionColumns(),
    ...stampColumns(),
    requestKey: text("request_key").notNull(),
    origin: text("origin")
      .$type<ExplanationOrigin>()
      .notNull()
      .default(ExplanationOrigins.REVIEWER),
    reviewerId: bigint("reviewer_id", {
      mode: "bigint",
    }).$type<ReviewerId>(),
    state: text("state").$type<ExplanationAttemptState>().notNull(),
    inputs: jsonDocument("inputs").notNull(),
    runId: uuid("run_id").unique(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failure: text("failure"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
  },
  (table) => [
    index("explanation_attempt_pr_idx").on(table.pullRequestId),
    index("explanation_attempt_revision_idx").on(table.briefId, table.id),
    uniqueIndex("explanation_attempt_active_idx")
      .on(table.briefId, table.requestKey)
      .where(isOneOf(table.state, ACTIVE_STATES)),
    check(
      "explanation_attempt_state_check",
      isOneOf(table.state, Object.values(ExplanationAttemptStates)),
    ),
    check(
      "explanation_attempt_origin_check",
      isOneOf(table.origin, Object.values(ExplanationOrigins)),
    ),
    check(
      "explanation_attempt_reviewer_check",
      isNullOnlyWhere(
        table.reviewerId,
        table.origin,
        ExplanationOrigins.AUTOMATIC,
      ),
    ),
    check("explanation_attempt_inputs_check", isJsonObject(table.inputs)),
  ],
);

export const explanationResult = pgTable(
  "explanation_result",
  {
    ...revisionColumns(),
    attemptId: bigint("attempt_id", { mode: "bigint" })
      .notNull()
      .references(() => explanationAttempt.id, { onDelete: "cascade" }),
    bodyVersion: bodyVersionColumn(),
    ...artifactColumns(),
  },
  (table) => [
    uniqueIndex("explanation_result_attempt_idx").on(table.attemptId),
    index("explanation_result_pr_idx").on(table.pullRequestId, table.id),
    index("explanation_result_revision_idx").on(table.briefId, table.id),
    check("explanation_result_body_check", isJsonObject(table.body)),
  ],
);
