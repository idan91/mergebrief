import { CountTailKeys } from "./types";
import type { CountTail } from "./types";

export function deriveCountTail(startedRuns: number, cap: number): CountTail {
  if (startedRuns > cap) {
    return { key: CountTailKeys.PAST_CAP, runs: startedRuns - cap };
  }
  return { key: CountTailKeys.REMAINING, runs: cap - startedRuns };
}
