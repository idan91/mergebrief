import type { Mutable } from "types/utils";
import type { CombinedEstimateResponse } from "contract";
import type { PullRequestAccess } from "../../../../access/types";
import type { BriefQuery } from "../reads/schemas";
import type { CombinedContext, CombinedReading } from "./types";

export async function estimateCombined(
  ctx: CombinedContext,
  access: PullRequestAccess,
  reading: CombinedReading,
  span: BriefQuery,
): Promise<CombinedEstimateResponse> {
  const { policy, current, target } = reading;
  if (!policy?.display || !(policy.initial || policy.updates)) {
    return { available: false, reason: "disabled" };
  }
  if (!current) {
    return { available: false, reason: "stale" };
  }
  if (!ctx.combined) {
    return { available: false, reason: "unavailable" };
  }
  const quote = await ctx.combined.quote(access, target, span);
  if (!quote.available) {
    return { available: false, reason: quote.reason };
  }
  const { quoteId, expiresAt, inputTokens, maxOutputTokens, reservedMicros } =
    quote;
  const response: Mutable<
    Extract<CombinedEstimateResponse, { available: true }>
  > = {
    available: true as const,
    quoteId,
    expiresAt,
    inputTokens,
    maxOutputTokens,
  };
  if (quote.route) {
    const { provider, model, effort } = quote.route;
    response.route = { provider, model, effort };
  }
  if (reservedMicros === undefined) {
    return response;
  }
  return { ...response, reservedMicros };
}
