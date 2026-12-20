import {
  EXPECTED_VIEWER_HEADER,
  ProductActionIds,
  type RequestCombinedBody,
} from "contract";
import { request } from "@web/data/request";
import { attemptSchema } from "./schemas";
import type { CombinedAttempt, CombinedScope } from "./types";

const REQUEST_TIMEOUT_MS = 30_000;

export function requestCombined(
  scope: CombinedScope,
  body: RequestCombinedBody,
): Promise<CombinedAttempt> {
  const { repoId, prNumber, base, head, viewerId } = scope;
  return request(
    ProductActionIds.REQUEST_COMBINED,
    {
      params: { repoId, prNumber },
      query: { base, head },
      headers: { [EXPECTED_VIEWER_HEADER]: viewerId },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
    attemptSchema,
  );
}
