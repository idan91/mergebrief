import { RequestBounds, type MintTokenBody } from "contract";
import { z } from "zod/v4";
import { AccessLevels } from "types/access-levels";
import { MAX_EXPIRY_DAYS } from "./consts";

/**
 * Mint body. `expiresInDays` is a whole number of days, `null` = NO expiry
 * (the adopter's call for self-host CI), omitted = the 90-day default.
 * `scope` is immutable for the token's life, narrowing later is a new token.
 */
export const mintBodySchema = z.object({
  name: z.string().trim().min(1).max(RequestBounds.TOKEN_NAME_LENGTH),
  // REQUIRED, no default. A fallback mints reach the caller never chose.
  scope: z.enum(AccessLevels),
  expiresInDays: z
    .number()
    .int()
    .min(1)
    .max(MAX_EXPIRY_DAYS)
    .nullable()
    .exactOptional(),
}) satisfies z.ZodType<MintTokenBody>;
