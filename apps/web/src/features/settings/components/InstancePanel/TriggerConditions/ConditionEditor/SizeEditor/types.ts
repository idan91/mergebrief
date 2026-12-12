import type { ValueOf } from "types";

import type { ConditionValues } from "../../types";

/** The two ends of a size bound, as the stored block names them. */
export const BoundEnds = {
  MIN: "min",
  MAX: "max",
} as const;
export type BoundEnd = ValueOf<typeof BoundEnds>;

/** The Size row's values: its bounds and its fields' text as typed. */
export type SizeValues = Pick<ConditionValues, "size" | "sizeText">;
