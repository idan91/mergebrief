import type { RequestCombinedBody } from "contract";
import { z } from "zod/v4";
import { shaSchema } from "../reads/schemas";

const singleRef = z.tuple([shaSchema.regex(/\S/)]).transform(([ref]) => ref);
export const combinedQuerySchema = z.object({
  base: singleRef,
  head: singleRef,
});

export const requestCombinedSchema = z.strictObject({
  quoteId: z.string().regex(/^[0-9a-f]{64}$/),
}) satisfies z.ZodType<RequestCombinedBody>;
