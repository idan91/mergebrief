import { PrStates } from "types";
import type { Mutable } from "types/utils";
import type { ExplanationEstimateResponse } from "contract";
import type { PullRequestAccess } from "../../../../access/types";
import type { BriefQuery } from "../reads/schemas";
import type { ExplanationContext, ExplanationReading } from "./types";

export async function estimateExplanation(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  reading: ExplanationReading,
  span: BriefQuery,
): Promise<ExplanationEstimateResponse> {
  const { policy, current, verificationFailure, target } = reading;
  if (!policy) {
    return { available: false, reason: "disabled" };
  }
  if (verificationFailure) {
    return { available: false, reason: "unavailable" };
  }
  const stale = !current || reading.row.state === PrStates.CLOSED;
  if (stale) {
    return { available: false, reason: "stale" };
  }
  if (!ctx.explanation) {
    return { available: false, reason: "unavailable" };
  }
  const quote = await ctx.explanation.quote(access, target, span);
  if (!quote.available) {
    return { available: false, reason: quote.reason };
  }
  const { quoteId, expiresAt, inputTokens, maxOutputTokens } = quote;
  const response: Mutable<
    Extract<ExplanationEstimateResponse, { available: true }>
  > = {
    available: true as const,
    quoteId,
    expiresAt,
    inputTokens,
    maxOutputTokens,
  };
  if (quote.calls) {
    response.calls = quote.calls;
  }
  if (quote.route) {
    const { provider, model, effort } = quote.route;
    response.route = { provider, model, effort };
  }
  return response;
}
