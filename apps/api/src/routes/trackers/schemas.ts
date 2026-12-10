import { z } from "zod/v4";
import { wireRevisionSchema } from "../allowed-lists/schemas";

/** The entry is any value here: one of the right body shape that breaks the file's schema answers its own code. */
export const saveTrackerBodySchema = z.strictObject({
  tracker: z.unknown().refine((tracker) => tracker !== undefined),
  readRevision: wireRevisionSchema,
});
