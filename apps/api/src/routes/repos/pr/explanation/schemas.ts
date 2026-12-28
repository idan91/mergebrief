import type { RequestExplanationBody } from "contract";
import { z } from "zod/v4";
import { shaSchema } from "../reads/schemas";

const singleRef = z.tuple([shaSchema.regex(/\S/)]).transform(([ref]) => ref);
export const explanationQuerySchema = z.object({
  base: singleRef,
  head: singleRef,
});

export const requestExplanationSchema = z.strictObject({
  quoteId: z.string().regex(/^[0-9a-f]{64}$/),
}) satisfies z.ZodType<RequestExplanationBody>;
