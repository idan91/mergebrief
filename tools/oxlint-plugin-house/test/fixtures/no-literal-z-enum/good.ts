import { z } from "zod/v4";
import { PrStates } from "types";

export const stateSchema = z.enum(PrStates);
export const openOrMergedSchema = z.enum([PrStates.OPEN, PrStates.MERGED]);
