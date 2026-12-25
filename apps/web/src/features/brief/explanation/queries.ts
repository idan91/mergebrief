import { queryOptions } from "@tanstack/react-query";
import {
  ProductQueryIds,
  EXPECTED_VIEWER_HEADER,
  type ExplanationResult,
} from "contract";
import { request } from "@web/data/request";
import {
  buildHistorySchema,
  buildEvidenceSchema,
  buildExplanationSchema,
  attemptSchema,
} from "./schemas";
import { derivePollInterval, isWaiting } from "./utils";
import type {
  ExplanationAttempt,
  ExplanationScope,
  ExplanationView,
} from "./types";

const ENTRY_FRESH_MS = 15_000;
const READ_TIMEOUT_MS = 15_000;

function buildRead(scope: ExplanationScope, signal: AbortSignal) {
  const { repoId, prNumber, base, head, viewerId } = scope;
  return {
    params: { repoId, prNumber },
    query: { base, head },
    headers: { [EXPECTED_VIEWER_HEADER]: viewerId },
    unauthorizedIsSignedOut: true,
    signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
  };
}

export function buildExplanationKey(scope: ExplanationScope | undefined) {
  return [ProductQueryIds.READ_EXPLANATION, scope] as const;
}

export function readExplanation(
  scope: ExplanationScope,
  signal: AbortSignal,
): Promise<ExplanationView> {
  const schema = buildExplanationSchema(scope);
  const args = buildRead(scope, signal);
  return request(ProductQueryIds.READ_EXPLANATION, args, schema);
}

export function buildExplanationQueryOptions(scope: ExplanationScope) {
  return queryOptions({
    queryKey: buildExplanationKey(scope),
    staleTime: ENTRY_FRESH_MS,
    retryOnMount: false,
    refetchOnWindowFocus: "always",
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => readExplanation(scope, signal),
    refetchInterval: ({ state }) => {
      const due = state.data?.awaitsAutomatic === true && !state.error;
      return due ? derivePollInterval(state.data?.attempt) : false;
    },
  });
}

const STATUS_RETRIES = 2;
export function buildExplanationStatusQueryOptions(
  scope: ExplanationScope,
  initial: ExplanationAttempt | undefined,
) {
  const id = initial?.id ?? "";
  return queryOptions({
    queryKey: [ProductQueryIds.READ_EXPLANATION_REQUEST, scope, id],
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
    queryFn: ({ signal }): Promise<ExplanationAttempt> => {
      const schema = attemptSchema.refine((attempt) => attempt.id === id);
      const args = buildRead(scope, signal);
      return request(
        ProductQueryIds.READ_EXPLANATION_REQUEST,
        { ...args, params: { ...args.params, id } },
        schema,
      );
    },
  });
}

/** The newest saved explanation when none is current; `null` when nothing can be read. */
export function buildSavedExplanationQueryOptions(
  scope: ExplanationScope,
  enabled: boolean,
) {
  return queryOptions({
    queryKey: [ProductQueryIds.READ_EXPLANATION_HISTORY, scope],
    enabled,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }): Promise<ExplanationResult | null> => {
      const args = buildRead(scope, signal);
      const { results } = await request(
        ProductQueryIds.READ_EXPLANATION_HISTORY,
        args,
        buildHistorySchema(scope),
      );
      const [newest] = results;
      if (!newest) {
        return null;
      }
      const { id: resultId } = newest;
      return request(
        ProductQueryIds.READ_EXPLANATION_EVIDENCE,
        { ...args, params: { ...args.params, resultId } },
        buildEvidenceSchema(scope, resultId),
      );
    },
  });
}
