import { queryOptions } from "@tanstack/react-query";
import {
  ProductQueryIds,
  EXPECTED_VIEWER_HEADER,
  type CombinedResult,
  ALLOWED_ID_PATTERN,
} from "contract";
import { request } from "@web/data/request";
import {
  buildRelatedCodeSchema,
  buildHistorySchema,
  buildEvidenceSchema,
  buildCombinedSchema,
  estimateSchema,
  attemptSchema,
} from "./schemas";
import { isWaiting, isPaused } from "./utils";
import type { CombinedAttempt, CombinedScope, CombinedView } from "./types";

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

export function buildCombinedEstimateQueryOptions(
  scope: CombinedScope,
  resultId: string | undefined,
) {
  return queryOptions({
    queryKey: [ProductQueryIds.ESTIMATE_COMBINED, scope, resultId],
    enabled: false,
    retry: false,
    gcTime: 0,
    queryFn: ({ signal }) =>
      request(
        ProductQueryIds.ESTIMATE_COMBINED,
        buildRead(scope, signal),
        estimateSchema,
      ),
  });
}

const POLL_INTERVAL_MS = 2_000;
const MAX_CHECKS = 60;
export function buildCombinedStatusQueryOptions(
  scope: CombinedScope,
  initial: CombinedAttempt | undefined,
) {
  const id = initial?.id ?? "";
  return queryOptions({
    queryKey: [ProductQueryIds.READ_COMBINED_REQUEST, scope, id],
    gcTime: 0,
    retry: false,
    initialData: initial,
    staleTime: Infinity,
    enabled: isWaiting(initial),
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: ({ state }) => {
      const active =
        isWaiting(state.data) &&
        !isPaused(state.data) &&
        !state.error &&
        state.dataUpdateCount < MAX_CHECKS;
      return active ? POLL_INTERVAL_MS : false;
    },
    queryFn: ({ signal }): Promise<CombinedAttempt> => {
      const schema = attemptSchema.refine((attempt) => attempt.id === id);
      const args = buildRead(scope, signal);
      return request(
        ProductQueryIds.READ_COMBINED_REQUEST,
        { ...args, params: { ...args.params, id } },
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

export function buildRelatedQueryOptions(
  scope: CombinedScope,
  result: CombinedResult,
) {
  return queryOptions({
    queryKey: [
      ProductQueryIds.READ_COMBINED_EVIDENCE,
      scope,
      result.id,
      "related",
    ],
    staleTime: ENTRY_FRESH_MS,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => {
      const args = buildRead(scope, signal);
      return request(
        ProductQueryIds.READ_COMBINED_EVIDENCE,
        {
          ...args,
          params: { ...args.params, resultId: result.id },
          query: { ...args.query, related: "1" },
        },
        buildRelatedCodeSchema(scope, result),
      );
    },
  });
}
