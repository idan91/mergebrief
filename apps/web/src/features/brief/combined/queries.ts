import { queryOptions } from "@tanstack/react-query";
import {
  ProductQueryIds,
  EXPECTED_VIEWER_HEADER,
  ALLOWED_ID_PATTERN,
} from "contract";
import { request } from "@web/data/request";
import {
  buildHistorySchema,
  buildEvidenceSchema,
  buildCombinedSchema,
} from "./schemas";
import type { CombinedScope, CombinedView } from "./types";

const ENTRY_FRESH_MS = 15_000;
const READ_TIMEOUT_MS = 15_000;

function buildRead(scope: CombinedScope, signal: AbortSignal) {
  const { repoId, prNumber, base, head, viewerId } = scope;
  return {
    params: { repoId, prNumber },
    query: { base, head },
    headers: { [EXPECTED_VIEWER_HEADER]: viewerId },
    unauthorizedIsSignedOut: true,
    signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
  };
}

export function buildCombinedQueryOptions(scope: CombinedScope) {
  return queryOptions({
    queryKey: [ProductQueryIds.READ_COMBINED, scope],
    staleTime: ENTRY_FRESH_MS,
    retryOnMount: false,
    refetchOnWindowFocus: "always",
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }): Promise<CombinedView> => {
      const schema = buildCombinedSchema(scope);
      return request(
        ProductQueryIds.READ_COMBINED,
        buildRead(scope, signal),
        schema,
      );
    },
  });
}

export function buildCombinedHistoryQueryOptions(
  scope: CombinedScope,
  enabled: boolean,
) {
  return queryOptions({
    queryKey: [ProductQueryIds.READ_COMBINED_HISTORY, scope],
    enabled,
    retry: false,
    gcTime: 0,
    queryFn: ({ signal }) =>
      request(
        ProductQueryIds.READ_COMBINED_HISTORY,
        buildRead(scope, signal),
        buildHistorySchema(scope),
      ),
  });
}

export function buildCombinedEvidenceQueryOptions(
  scope: CombinedScope,
  resultId: string,
) {
  return queryOptions({
    queryKey: [ProductQueryIds.READ_COMBINED_EVIDENCE, scope, resultId],
    enabled: ALLOWED_ID_PATTERN.test(resultId),
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => {
      const schema = buildEvidenceSchema(scope, resultId);
      const args = buildRead(scope, signal);
      return request(
        ProductQueryIds.READ_COMBINED_EVIDENCE,
        { ...args, params: { ...args.params, resultId } },
        schema,
      );
    },
  });
}
