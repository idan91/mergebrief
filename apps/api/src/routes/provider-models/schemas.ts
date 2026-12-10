import { ProviderModelsBounds, ProviderModelsQueryKeys } from "contract";
import { z } from "zod/v4";

// Digits only: `Number` alone would take "1e2", " 5" and an empty string.
const WHOLE_NUMBER = /^\d{1,9}$/;

const wholeNumberSchema = z
  .string()
  .regex(WHOLE_NUMBER)
  .transform((digits) => Number(digits));

/** `list-provider-models`' query string. A key it does not name is ignored. */
export const listModelsQuerySchema = z.object({
  [ProviderModelsQueryKeys.TEXT]: z
    .string()
    .trim()
    .max(ProviderModelsBounds.TEXT_MAX_LENGTH)
    .default(""),
  [ProviderModelsQueryKeys.OFFSET]: wholeNumberSchema.default(0),
  [ProviderModelsQueryKeys.LIMIT]: wholeNumberSchema
    .refine(
      (limit) =>
        limit >= ProviderModelsBounds.LIMIT_MIN &&
        limit <= ProviderModelsBounds.LIMIT_MAX,
    )
    .default(ProviderModelsBounds.LIMIT_DEFAULT),
});
