import { z } from "zod/v4";
import { wireRevisionSchema } from "../allowed-lists/schemas";

/**
 * A save's body as the wire carries it. `value` is any JSON here, so a body
 * of the right shape whose value breaks the setting's rule answers that
 * setting's own code, not `invalid-request`.
 */
export const settingValueBodySchema = z.strictObject({
  value: z.json(),
  readRevision: wireRevisionSchema,
});
