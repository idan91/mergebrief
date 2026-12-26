import { buildOpenEnumSchema } from "@web/utils/open-enum";
import { DiffSides, ReviewOutcomes } from "types";
import { z } from "zod/v4";
import type { PreviewReviewResponse } from "contract";

const commentSchema = z.object({
  filePath: z.string().min(1),
  body: z.string(),
  side: z.enum(DiffSides).exactOptional(),
  startSide: z.enum(DiffSides).exactOptional(),
  startLine: z.int().positive().exactOptional(),
  endLine: z.int().positive().exactOptional(),
});

const reviewSchema = z.object({
  account: z.string().min(1),
  head: z.string().min(1),
  outcome: z.enum(ReviewOutcomes),
  body: z.string().min(1),
  comments: z.array(commentSchema.readonly()).readonly(),
});
export const previewReviewSchema = reviewSchema
  .extend({
    fallbackBody: z.string().min(1).exactOptional(),
    previewId: z.string().trim().min(1),
  })
  .readonly() satisfies z.ZodType<PreviewReviewResponse>;

const sharedCommentSchema = commentSchema
  .extend({
    side: buildOpenEnumSchema(DiffSides).exactOptional(),
    startSide: buildOpenEnumSchema(DiffSides).exactOptional(),
  })
  .readonly();
const sharedReviewSchema = reviewSchema
  .extend({
    reviewId: z.int().positive(),
    outcome: buildOpenEnumSchema(ReviewOutcomes),
    body: z.string(),
    comments: z.array(sharedCommentSchema).readonly(),
  })
  .readonly();

export const sharedReviewsSchema = z
  .object({ reviews: z.array(sharedReviewSchema).readonly() })
  .readonly();
