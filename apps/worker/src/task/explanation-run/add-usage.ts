import type { ExplanationUsage } from "generators/explanation";
import type { Mutable } from "types/utils";

/** An unmeasured call leaves the total unknown. */
export function addUsage(
  first: ExplanationUsage | undefined,
  second: ExplanationUsage | undefined,
): ExplanationUsage | undefined {
  if (!first || !second) {
    return undefined;
  }
  const total: Mutable<ExplanationUsage> = {
    inputTokens: first.inputTokens + second.inputTokens,
    outputTokens: first.outputTokens + second.outputTokens,
  };
  const reasoningTokens =
    (first.reasoningTokens ?? 0) + (second.reasoningTokens ?? 0);
  if (reasoningTokens) {
    total.reasoningTokens = reasoningTokens;
  }
  return total;
}
