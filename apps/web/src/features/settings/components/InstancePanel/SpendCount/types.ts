import type { ValueOf } from "types";

/** What the count line says after the runs used: the runs left, or how far a lowered cap sits below the count. */
export const CountTailKeys = {
  REMAINING: "spend.remaining",
  PAST_CAP: "spend.pastCap",
} as const;
export type CountTailKey = ValueOf<typeof CountTailKeys>;

/** The count line's second half on a capped Instance. */
export interface CountTail {
  readonly key: CountTailKey;
  readonly runs: number;
}
