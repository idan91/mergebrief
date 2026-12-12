import { ALLOWED_ID_PATTERN, ALLOWED_LOGIN_PATTERN } from "contract";
import { z } from "zod/v4";

/** Postgres `bigint`'s ceiling: a larger id or revision can name no row. */
const INT64_MAX = 9_223_372_036_854_775_807n;

/** A decimal id or revision off the wire, as the store's `bigint`. */
export const wireIdSchema = z
  .string()
  .regex(ALLOWED_ID_PATTERN)
  .transform((digits) => BigInt(digits))
  .refine((value) => value <= INT64_MAX);

/** A revision off the wire. A fresh instance reads at revision 0. */
export const wireRevisionSchema = z.union([
  z.literal("0").transform(() => 0n),
  wireIdSchema,
]);

export const loginSchema = z.string().regex(ALLOWED_LOGIN_PATTERN);

export const addPersonBodySchema = z.strictObject({
  login: loginSchema,
  githubId: wireIdSchema,
  readRevision: wireRevisionSchema,
});

export const addAccountBodySchema = z.strictObject({
  githubId: wireIdSchema,
  readRevision: wireRevisionSchema,
});
