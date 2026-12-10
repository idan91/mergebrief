import { ProviderConnectionTypes } from "types/connections";
import { z } from "zod/v4";

/** The `:type` and `:provider` segments: a provider whose key a Connection holds. */
export const providerConnectionTypeSchema = z.enum(ProviderConnectionTypes);

/**
 * `save-connection`'s body as the wire carries it. `secret` is any text
 * here, so a body of the right shape whose secret breaks the rule answers
 * `connection-secret-invalid`, not `invalid-request`.
 */
export const saveConnectionBodySchema = z.strictObject({
  secret: z.string(),
});
