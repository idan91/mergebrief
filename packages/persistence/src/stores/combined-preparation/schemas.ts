import { IntentCheckSchema } from "brief-core/types";
import { z } from "zod/v4";

/** A brief's own copy of the request. An unreadable intent check never costs the title and description. */
export const BriefRequestSchema = z.object({
  pr: z.object({
    title: z.string(),
    description: z.string(),
    repo: z.string(),
  }),
  intentCheck: IntentCheckSchema.optional().catch(undefined),
});
