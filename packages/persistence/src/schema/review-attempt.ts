import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uuid,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { ReviewOutcomes, type ReviewOutcome } from "types/reviews";
import {
  ReviewAttemptStatuses,
  type ReviewAttemptStatus,
  type BriefRowId,
  type ReviewerId,
} from "../types";
import { brief } from "./brief";
import { isOneOf, isJsonArray } from "./checks";
import { tenantColumns, stampColumns, jsonDocument } from "./columns";

export const reviewAttempt = pgTable(
  "review_attempt",
  {
    ...tenantColumns(),
    briefId: bigint("brief_id", { mode: "bigint" })
      .$type<BriefRowId>()
      .notNull()
      .references(() => brief.id, { onDelete: "cascade" }),
    reviewerId: bigint("reviewer_id", { mode: "bigint" })
      .$type<ReviewerId>()
      .notNull(),
    account: text("account").notNull(),
    previewId: uuid("preview_id").notNull().defaultRandom().unique(),
    version: integer("version").notNull(),
    fingerprint: text("fingerprint").notNull(),
    outcome: text("outcome").$type<ReviewOutcome>().notNull(),
    body: text("body").notNull(),
    draftIds: bigint("draft_ids", { mode: "bigint" }).array().notNull(),
    status: text("status").$type<ReviewAttemptStatus>().notNull(),
    publishClaim: uuid("publish_claim"),
    reviewId: bigint("review_id", { mode: "bigint" }),
    reviewNodeId: text("review_node_id"),
    comments: jsonDocument("comments"),
    /** Submitted there without the body sent here, so `comments` is all it holds. */
    finishedOnGitHub: boolean("finished_on_github").notNull().default(false),
    ...stampColumns(),
  },
  (table) => [
    index("review_attempt_brief_reviewer_idx").on(
      table.briefId,
      table.reviewerId,
    ),
    uniqueIndex("review_attempt_claim_idx").on(table.publishClaim),
    uniqueIndex("review_attempt_review_idx").on(table.briefId, table.reviewId),
    check(
      "review_attempt_status_check",
      isOneOf(table.status, Object.values(ReviewAttemptStatuses)),
    ),
    check(
      "review_attempt_outcome_check",
      isOneOf(table.outcome, Object.values(ReviewOutcomes)),
    ),
    check("review_attempt_comments_check", isJsonArray(table.comments)),
    check(
      "review_attempt_dispatch_check",
      sql`${table.status} not in ('dispatched','confirmed') or (${table.reviewId} is not null and ${table.comments} is not null and ${table.publishClaim} is not null)`,
    ),
  ],
);
