import { z } from "zod/v4";

export const RunIdSchema = z.guid();

export const UsageSchema = z
  .object({
    inputTokens: z.int32().nonnegative(),
    outputTokens: z.int32().nonnegative(),
    reasoningTokens: z.int32().nonnegative().exactOptional(),
  })
  .refine(
    ({ reasoningTokens, outputTokens }) =>
      reasoningTokens === undefined || reasoningTokens <= outputTokens,
  );

export const BilledMicrosSchema = z.union([
  z.int64().nonnegative(),
  z.int().nonnegative().transform(BigInt),
]);
