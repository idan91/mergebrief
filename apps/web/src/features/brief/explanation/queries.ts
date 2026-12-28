import { queryOptions, type QueryFunctionContext } from "@tanstack/react-query";
import {
  ProductQueryIds,
  EXPECTED_VIEWER_HEADER,
  type ExplanationResult,
} from "contract";
import { HttpStatuses } from "types/http";
import { ApiError } from "@web/data/apiFetch";
import { request } from "@web/data/request";
import {
  buildHistorySchema,
  buildEvidenceSchema,
  buildExplanationSchema,
  attemptSchema,
} from "./schemas";
import {
  deriveAutomaticPollInterval,
  derivePollInterval,
  isWaiting,
  lostAccess,
} from "./utils";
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

const READ_RETRIES = 2;

/** Any answer below a server error will not change by asking again. */
export function shouldRetryRead(failures: number, error: Error): boolean {
  const answered =
    error instanceof ApiError &&
    error.status < HttpStatuses.INTERNAL_SERVER_ERROR;
  return failures < READ_RETRIES && !answered;
}

type Read<Data> = (signal: AbortSignal) => Promise<Data>;

/** A refusal stands until a read succeeds, so an outage after it never brings the text back. */
async function readKeepingRefusal<Data>(
  { client, queryKey, signal }: QueryFunctionContext,
  read: Read<Data>,
): Promise<Data> {
  try {
    return await read(signal);
  } catch (error) {
    const previous = client.getQueryState(queryKey)?.error;
    throw lostAccess(previous) ? previous : error;
  }
}

export function buildExplanationKey(scope: ExplanationScope | undefined) {
  return [ProductQueryIds.READ_EXPLANATION, scope] as const;
}

export function readExplanation(
  scope: ExplanationScope,
  context: QueryFunctionContext,
): Promise<ExplanationView> {
  const schema = buildExplanationSchema(scope);
  return readKeepingRefusal(context, (signal) => {
    const args = buildRead(scope, signal);
    return request(ProductQueryIds.READ_EXPLANATION, args, schema);
  });
}

export function buildExplanationQueryOptions(scope: ExplanationScope) {
  return queryOptions({
    queryKey: buildExplanationKey(scope),
    staleTime: ENTRY_FRESH_MS,
    retryOnMount: false,
    refetchOnWindowFocus: "always",
    gcTime: 0,
    retry: shouldRetryRead,
    queryFn: (context) => readExplanation(scope, context),
    refetchInterval: ({ state }) =>
      deriveAutomaticPollInterval(state.data, state.error),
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

async function readSavedExplanation(
  scope: ExplanationScope,
  signal: AbortSignal,
): Promise<ExplanationResult | null> {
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
}

/** The newest saved explanation when none is current; `null` when nothing can be read. */
export function buildSavedExplanationQueryOptions(
  scope: ExplanationScope,
  enabled: boolean,
) {
  return queryOptions({
    queryKey: [ProductQueryIds.READ_EXPLANATION_HISTORY, scope],
    enabled,
    retry: shouldRetryRead,
    gcTime: 0,
    queryFn: (context) =>
      readKeepingRefusal(context, (signal) =>
        readSavedExplanation(scope, signal),
      ),
  });
}
