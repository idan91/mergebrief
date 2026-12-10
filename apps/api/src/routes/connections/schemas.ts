import { ConnectionTypes } from "types/connections";
import { z } from "zod/v4";

/** The `:type` segment: a Connection type the instance knows. */
export const connectionTypeSchema = z.enum(ConnectionTypes);

/**
 * `save-connection`'s body as the wire carries it. `secret` is any text
 * here, so a body of the right shape whose secret breaks the rule answers
 * `connection-secret-invalid`, not `invalid-request`.
 */
export const saveConnectionBodySchema = z.strictObject({
  secret: z.string(),
});
