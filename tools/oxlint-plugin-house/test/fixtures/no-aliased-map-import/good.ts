import { RiskSurfaceAttributes } from "brief-core/types";
import { PrStates, type PrState } from "types";
import type { Options as SanitizeSchema } from "rehype-sanitize";

export const ATTRIBUTE_LIST = Object.values(RiskSurfaceAttributes);
export const OPEN: PrState = PrStates.OPEN;
export type RenderSchema = SanitizeSchema;
