import { z } from "zod/v4";
import { PrStates } from "types";

export const stateSchema = z.enum(["open", "merged"]);
export const mixedSchema = z.enum([PrStates.OPEN, "closed"]);
