import {
  EXPECTED_VIEWER_HEADER,
  ProductActionIds,
  ProductQueryIds,
} from "contract";
import { request } from "@web/data/request";
import { attemptSchema, estimateSchema } from "./schemas";
import type { CombinedAttempt, CombinedScope } from "./types";
import { lostAccess } from "./utils";

const START_TIMEOUT_MS = 45_000;

export type CombinedStart =
  | { readonly refusal: string }
  | { readonly attempt: CombinedAttempt };

function buildCall({ repoId, prNumber, base, head, viewerId }: CombinedScope) {
  return {
    params: { repoId, prNumber },
    query: { base, head },
    headers: { [EXPECTED_VIEWER_HEADER]: viewerId },
    signal: AbortSignal.timeout(START_TIMEOUT_MS),
  };
}

/** Sends nothing to a model, so a failure here means no run started. */
async function readEstimate(scope: CombinedScope) {
  try {
    return await request(
      ProductQueryIds.ESTIMATE_COMBINED,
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

export async function startCombined(
  scope: CombinedScope,
): Promise<CombinedStart> {
  const estimate = await readEstimate(scope);
  if (!estimate.available) {
    return { refusal: estimate.reason };
  }
  const { quoteId } = estimate;
  const attempt = await request(
    ProductActionIds.REQUEST_COMBINED,
    { ...buildCall(scope), body: { quoteId } },
    attemptSchema,
  );
  return { attempt };
}
