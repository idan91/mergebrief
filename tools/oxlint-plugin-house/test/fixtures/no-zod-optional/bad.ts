import { z } from "zod/v4";

export const memberSchema = z.object({
  title: z.string().optional(), // reports
  parent: z.optional(z.number()), // reports
  headRef: z.string().exactOptional(),
});
