import { CountTailKeys } from "./types";
import type { CountTail } from "./types";

/** The runs left under the cap, or how far past it a cap lowered mid-day leaves the count. */
export function deriveCountTail(startedRuns: number, cap: number): CountTail {
  if (startedRuns > cap) {
    return { key: CountTailKeys.PAST_CAP, runs: startedRuns - cap };
  }
  return { key: CountTailKeys.REMAINING, runs: cap - startedRuns };
}
