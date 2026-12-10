import {
  ConnectionTypes,
  ProviderConnectionTypes,
} from "types/connections";
import { z } from "zod/v4";

/** The `:type` segment: a Connection type the instance knows. */
export const connectionTypeSchema = z.enum(ConnectionTypes);

/** The `:provider` segment: a provider whose key a Connection holds. */
export const providerConnectionTypeSchema = z.enum(ProviderConnectionTypes);

/**
 * `save-connection`'s body as the wire carries it. Each field is any text
 * here, so a body of the right shape whose secret, email or site breaks its
 * rule answers that rule's code, not `invalid-request`. Which fields a type
 * takes is the save target's to decide (`logic/save-target.ts`).
 */
export const saveConnectionBodySchema = z.strictObject({
  secret: z.string(),
  email: z.string().optional(),
  site: z.string().optional(),
});
