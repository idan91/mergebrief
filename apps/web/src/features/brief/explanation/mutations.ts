import {
  EXPECTED_VIEWER_HEADER,
  ProductActionIds,
  ProductQueryIds,
} from "contract";
import { request } from "@web/data/request";
import { attemptSchema, estimateSchema } from "./schemas";
import type { ExplanationAttempt, ExplanationScope } from "./types";
import { lostAccess } from "./utils";

/** A very large pull request is read and measured in full before either request answers. */
const START_TIMEOUT_MS = 120_000;

export type ExplanationStart =
  | { readonly refusal: string }
  | { readonly attempt: ExplanationAttempt };

function buildCall({
  repoId,
  prNumber,
  base,
  head,
  viewerId,
}: ExplanationScope) {
  return {
    params: { repoId, prNumber },
    query: { base, head },
    headers: { [EXPECTED_VIEWER_HEADER]: viewerId },
    signal: AbortSignal.timeout(START_TIMEOUT_MS),
  };
}

/** Sends nothing to a model, so a failure here means no run started. */
async function readEstimate(scope: ExplanationScope) {
  try {
    return await request(
      ProductQueryIds.ESTIMATE_EXPLANATION,
      buildCall(scope),
      estimateSchema,
    );
  } catch (error) {
    if (lostAccess(error)) {
      throw error;
    }
    return { available: false as const, reason: "unavailable" };
  }
}

export async function startExplanation(
  scope: ExplanationScope,
): Promise<ExplanationStart> {
  const estimate = await readEstimate(scope);
  if (!estimate.available) {
    return { refusal: estimate.reason };
  }
  const { quoteId } = estimate;
  const attempt = await request(
    ProductActionIds.REQUEST_EXPLANATION,
    { ...buildCall(scope), body: { quoteId } },
    attemptSchema,
  );
  return { attempt };
}
