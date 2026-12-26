// The outcome and the review body. The comments come off the session, and
// the commit off the named Brief's head; the request carries neither.
import { z } from "zod/v4";
import {
  RequestBounds,
  type PreviewReviewBody,
  type ConfirmReviewBody,
} from "contract";
import { DiffSides, ReviewOutcomes } from "types";

export const submitBodySchema = z.strictObject({
  includeReceipt: z.boolean().exactOptional(),
  outcome: z.enum(ReviewOutcomes),
  body: z
    .string()
    .max(RequestBounds.BODY_LENGTH)
    .refine((words) => words.isWellFormed() && !words.includes("\0"))
    .exactOptional(),
  unconfirmedPreviewId: z.uuid().exactOptional(),
}) satisfies z.ZodType<PreviewReviewBody>;

export const confirmBodySchema = z.strictObject({
  previewId: z.uuid(),
  checkOnly: z.boolean().exactOptional(),
}) satisfies z.ZodType<ConfirmReviewBody>;

export const sharedCommentsSchema = z.array(
  z.object({
    filePath: z.string(),
    body: z.string(),
    side: z.enum(DiffSides).exactOptional(),
    startSide: z.enum(DiffSides).exactOptional(),
    startLine: z.number().exactOptional(),
    endLine: z.number().exactOptional(),
  }),
);
