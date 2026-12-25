import {
  ChangeGroupSchema,
  ChunkSchema,
  IntentCheckSchema,
  ReadingOrderStepSchema,
} from "brief-core/types";
import { z } from "zod/v4";

/** A brief's own copy of the request. What else it cannot read never costs the title and description. */
export const BriefRequestSchema = z.object({
  pr: z.object({
    title: z.string(),
    description: z.string(),
    repo: z.string(),
  }),
  intentCheck: IntentCheckSchema.optional().catch(undefined),
  changeGroups: z
    .array(ChangeGroupSchema.pick({ id: true, title: true, summary: true }))
    .catch([]),
  readingOrder: z
    .array(ReadingOrderStepSchema.pick({ groupId: true }))
    .catch([]),
  /** Unreadable, no file is shortened. */
  chunks: z
    .array(
      ChunkSchema.pick({ file: true, concern: true, loc: true }).extend({
        riskSurface: z.array(z.string()),
        changeGroupId: z.string().optional().catch(undefined),
      }),
    )
    .catch([]),
});
export type BriefRequest = z.infer<typeof BriefRequestSchema>;
