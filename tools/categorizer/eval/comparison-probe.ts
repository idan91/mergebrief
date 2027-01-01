import { priceUsage, type PriceRow } from "./cost";

interface ComparisonBudget {
  readonly input: number;
  readonly schema: number;
  readonly output: number;
  readonly reasoning: number | undefined;
  readonly reads: number;
  readonly sends: number;
  readonly price: PriceRow;
}

export function boundComparisonSpend(
  requests: readonly (ComparisonBudget | undefined)[],
): number | undefined {
  let cost = 0;
  for (const request of requests) {
    if (!request || request.reads !== 0 || request.reasoning === undefined) {
      return undefined;
    }
    const { input, schema, output, reasoning, sends, price } = request;
    const tokens = [input, schema, output, reasoning, sends];
    if (
      tokens.some((value) => !Number.isSafeInteger(value) || value < 0) ||
      sends === 0 ||
      input === 0 ||
      schema === 0 ||
      output === 0
    ) {
      return undefined;
    }
    const usage = {
      calls: sends,
      inputTokens: sends * (input + schema),
      outputTokens: sends * (output + reasoning),
      cacheReadTokens: 0,
    };
    cost += priceUsage("", usage, price);
  }
  return Number.isFinite(cost) ? cost : undefined;
}

export function comparePermittedResults(
  atSend: string | null | undefined,
  atView: string | null | undefined,
): "unknown" | "unavailable" | "same" | "different" {
  if (atSend === undefined || atView === undefined) {
    return "unknown";
  }
  if (!atSend || !atView) {
    return "unavailable";
  }
  return atSend === atView ? "same" : "different";
}
