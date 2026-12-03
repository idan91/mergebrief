import { z } from "zod/v4";

export const memberSchema = z
  .object({
    title: z.string().exactOptional(),
    parent: z.number().exactOptional(),
  })
  .readonly();
