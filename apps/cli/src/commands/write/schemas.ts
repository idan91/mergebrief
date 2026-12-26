import { z } from "zod/v4";
import type { PreviewReviewBody } from "contract";

// Unknown outcomes still reach the server, as they do in the flag form.
export const previewBodySchema = z.strictObject({
  outcome: z.string(),
  body: z.string().exactOptional(),
  includeReceipt: z.boolean().exactOptional(),
}) satisfies z.ZodType<
  Omit<PreviewReviewBody, "outcome"> & { outcome: string }
>;

export const previewIdSchema = z.uuid();
