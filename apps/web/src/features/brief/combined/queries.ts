import { queryOptions } from "@tanstack/react-query";
import {
  ProductQueryIds,
  EXPECTED_VIEWER_HEADER,
  type CombinedResult,
} from "contract";
import { request } from "@web/data/request";
import {
  buildHistorySchema,
  buildEvidenceSchema,
  buildCombinedSchema,
  attemptSchema,
} from "./schemas";
import { derivePollInterval, isWaiting } from "./utils";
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

export function buildCombinedKey(scope: CombinedScope | undefined) {
  return [ProductQueryIds.READ_COMBINED, scope] as const;
}

export function readCombined(
  scope: CombinedScope,
  signal: AbortSignal,
): Promise<CombinedView> {
  const schema = buildCombinedSchema(scope);
  const args = buildRead(scope, signal);
  return request(ProductQueryIds.READ_COMBINED, args, schema);
}

export function buildCombinedQueryOptions(scope: CombinedScope) {
  return queryOptions({
    queryKey: buildCombinedKey(scope),
    staleTime: ENTRY_FRESH_MS,
    retryOnMount: false,
    refetchOnWindowFocus: "always",
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => readCombined(scope, signal),
    refetchInterval: ({ state }) => {
      const due = state.data?.awaitsAutomatic === true && !state.error;
      return due ? derivePollInterval(state.data?.attempt) : false;
    },
  });
}

const STATUS_RETRIES = 2;
export function buildCombinedStatusQueryOptions(
  scope: CombinedScope,
  initial: CombinedAttempt | undefined,
) {
  const id = initial?.id ?? "";
  return queryOptions({
    queryKey: [ProductQueryIds.READ_COMBINED_REQUEST, scope, id],
    gcTime: 0,
    retry: STATUS_RETRIES,
    initialData: initial,
    staleTime: Infinity,
    enabled: isWaiting(initial),
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: ({ state }) => {
      const active = isWaiting(state.data) && !state.error;
      return active ? derivePollInterval(state.data) : false;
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

/** The newest saved explanation when none is current; `null` when nothing can be read. */
export function buildSavedCombinedQueryOptions(
  scope: CombinedScope,
  enabled: boolean,
) {
  return queryOptions({
    queryKey: [ProductQueryIds.READ_COMBINED_HISTORY, scope],
    enabled,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }): Promise<CombinedResult | null> => {
      const args = buildRead(scope, signal);
      const { results } = await request(
        ProductQueryIds.READ_COMBINED_HISTORY,
        args,
        buildHistorySchema(scope),
      );
      const [newest] = results;
      if (!newest) {
        return null;
      }
      const { id: resultId } = newest;
      return request(
        ProductQueryIds.READ_COMBINED_EVIDENCE,
        { ...args, params: { ...args.params, resultId } },
        buildEvidenceSchema(scope, resultId),
      );
    },
  });
}
