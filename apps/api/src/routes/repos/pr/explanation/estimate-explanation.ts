import { PrStates } from "types";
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
  return ctx.explanation.quote(access, target, span);
}
