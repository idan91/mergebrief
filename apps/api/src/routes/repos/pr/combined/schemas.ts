import { z } from "zod/v4";
import { shaSchema } from "../reads/schemas";

const singleRef = z.tuple([shaSchema.regex(/\S/)]).transform(([ref]) => ref);
export const combinedQuerySchema = z.object({
  base: singleRef,
  head: singleRef,
});
