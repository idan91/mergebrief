// The feature's queryOptions door, referenced by routes: react-query
// descriptors for the DB-backed read API, all over the isomorphic `apiFetch`
// boundary so loaders can SSR-prefetch them and the client refetches through
// the same gate. Artifact bodies are immutable per span (natural-key upserts)
// → Infinity staleTime; the list and PR-meta are live projections → short
// staleTime.
import {
  hashKey,
  skipToken,
  queryOptions,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";

import {
  buildOperationPath,
  EXPECTED_VIEWER_HEADER,
  DiffModes,
  ProductQueryIds,
  VIDEO_ASSETS_MISSING_PARAM,
  type AttachmentAssetId,
  type DiffMode,
  type OperationParams,
  type PlannedGroupsResponse,
  type ProductQueryId,
  type VideoAssetsResponse,
} from "contract";
import { HttpStatuses, type ComparisonBaselineLabel } from "types";
import { z } from "zod/v4";

import {
  ApiError,
  ApiErrorCodes,
  type ApiFetchInit,
} from "../../data/apiFetch";
import { buildPath, request, requestText } from "../../data/request";
import type { ApiRequest } from "../../data/request/types";
import { getSsrWarnSink } from "../../data/ssrWarnSink";
import {
  briefContextSchema,
  type Brief,
  type ComparisonMarks,
  parseBrief,
  parseComparisonMarks,
  parseDeltaBrief,
  parseRevisionNarrativeArtifact,
  type PullStack,
  type RepoConfigContext,
} from "@web/features/brief/model";
import {
  parseReviewSessionPayload,
  type ReviewSessionPayload,
  type SessionReadListener,
  type SessionReadSource,
} from "../review/session";
import type { StoredRevisionNarrative } from "brief-core/artifact";
import {
  BRIEF_READ_GC_MS,
  LIVE_POLL_MS,
  MERGED_POLL_MS,
  VIDEO_ASSETS_STALE_MS,
} from "./consts";
import {
  briefLayoutReplySchema,
  plannedGroupsSchema,
  prSummarySchema,
  pullStackSchema,
  videoAssetsSchema,
} from "./schemas";
import type { PrComparisons, PrSummary, StoredBriefLayout } from "./types";
import { isFullCommitSha } from "@web/utils/commit-sha";
import { buildBriefReadHeaders } from "./utils/brief-read-headers";
import {
  resolvePollMs,
  resolveTwoPacePollMs,
  type PollRead,
} from "./utils/poll-backoff";

/** A stored body is checked only for being an object; its reader parses the rest. */
const storedObjectSchema = z.record(z.string(), z.unknown());

/** Any JSON body; its reader judges the shape and can say why it refused. */
const jsonBodySchema = z.unknown();

/** A 2xx body its reader refused, named by the operation's path. */
function buildMalformedError<Id extends ProductQueryId>(
  id: Id,
  params: OperationParams<Id>,
): ApiError {
  const path = buildOperationPath(id, params);
  return new ApiError(ApiErrorCodes.MALFORMED, HttpStatuses.OK, path);
}

function readPrSummary(
  repoId: string,
  prNumber: number,
  init: Pick<ApiFetchInit, "headers">,
): Promise<PrSummary> {
  return request(
    ProductQueryIds.READ_PULL,
    { ...init, params: { repoId, prNumber } },
    prSummarySchema,
  );
}

/**
 * PR meta, the single generation-status poll target. `QUICK_READ` is for a
 * caller that asks again itself, `useAskAgain`.
 */
export function buildPrMetaQueryOptions(
  repoId: string,
  prNumber: number,
  init: Pick<ApiFetchInit, "headers"> = {},
) {
  return queryOptions({
    queryKey: ["pr-meta", repoId, prNumber],
    queryFn: () => readPrSummary(repoId, prNumber, init),
    staleTime: 2_000,
  });
}

/** Below the poll so a refocus after a hidden stretch refetches at once. */
const STACK_STALE_MS = 15_000;

function readPrStack(repoId: string, prNumber: number): Promise<PullStack> {
  return request(
    ProductQueryIds.READ_STACK,
    { params: { repoId, prNumber } },
    pullStackSchema,
  );
}

/** A stack answer, and whether the page knew of the merge when it asked. */
interface PrStackRead extends PullStack {
  readonly askedAfterMerge: boolean;
}

/**
 * A merged PR's recorded stack is final. "No stack" read before the merge
 * may hide a recorded one, so only one asked for after it slows the poll.
 */
function resolveStackPollMs(
  read: PollRead & { readonly data: PrStackRead | undefined },
  isMerged: boolean,
): number | false {
  const { data } = read;
  const isRecorded = data?.asOf !== undefined;
  if (isMerged && isRecorded) {
    return false;
  }

  const hasNoStackAfterMerge =
    data?.askedAfterMerge === true && data.stack === undefined;
  if (hasNoStackAfterMerge) {
    return resolveTwoPacePollMs(read, MERGED_POLL_MS, LIVE_POLL_MS);
  }
  return resolvePollMs(read, LIVE_POLL_MS);
}

/** The PR's stack on GitHub now, or the record for a closed PR, polled while the tab is visible. */
export function buildPrStackQueryOptions(
  repoId: string,
  prNumber: number,
  isMerged: boolean,
) {
  return queryOptions({
    queryKey: ["pr-stack", repoId, prNumber],
    queryFn: async (): Promise<PrStackRead> => {
      const stack = await readPrStack(repoId, prNumber);
      return { ...stack, askedAfterMerge: isMerged };
    },
    staleTime: STACK_STALE_MS,
    refetchInterval: ({ state }) => resolveStackPollMs(state, isMerged),
  });
}

function readVideoAssets(
  repoId: string,
  prNumber: number,
  missingAssetId?: AttachmentAssetId,
): Promise<VideoAssetsResponse> {
  const query = { [VIDEO_ASSETS_MISSING_PARAM]: missingAssetId };
  return request(
    ProductQueryIds.LIST_VIDEO_ASSETS,
    { params: { repoId, prNumber }, query },
    videoAssetsSchema,
  );
}

/** The pasted assets GitHub rendered as a video; read only once a bare asset line asks. */
export function buildVideoAssetsQueryOptions(repoId: string, prNumber: number) {
  return queryOptions({
    queryKey: ["video-assets", repoId, prNumber],
    queryFn: () => readVideoAssets(repoId, prNumber),
    staleTime: VIDEO_ASSETS_STALE_MS,
  });
}

/**
 * Reads the list again into the same cache entry, naming the bare line's id
 * the cached answer lacks, so the API reads past its own young copy once.
 */
export function refetchVideoAssetsForMissing(
  queryClient: QueryClient,
  repoId: string,
  prNumber: number,
  missingAssetId: AttachmentAssetId,
): Promise<VideoAssetsResponse> {
  const { queryKey } = buildVideoAssetsQueryOptions(repoId, prNumber);
  return queryClient.fetchQuery({
    queryKey,
    queryFn: () => readVideoAssets(repoId, prNumber, missingAssetId),
    staleTime: 0,
  });
}

async function readDbBrief(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
): Promise<Brief> {
  const params = { repoId, prNumber };
  const body = await requestText(ProductQueryIds.READ_BRIEF, {
    params,
    query: { base, head },
    headers: buildBriefReadHeaders(),
  });
  // Route loaders SSR-prefetch this read, so the sink is what keeps a
  // repair on a STORED Brief from shipping with zero signal. The browser
  // refetch resolves no sink and stays silent by design.
  const parsed = parseBrief(body, await getSsrWarnSink());
  if (!parsed.ok) {
    throw buildMalformedError(ProductQueryIds.READ_BRIEF, params);
  }
  return parsed.value;
}

async function readDbBriefLayout(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
): Promise<StoredBriefLayout> {
  const reply = await request(
    ProductQueryIds.READ_BRIEF_LAYOUT,
    { params: { repoId, prNumber }, query: { base, head } },
    briefLayoutReplySchema,
  );
  const layout: StoredBriefLayout = {};
  if (reply.layout !== undefined) {
    layout.body = reply.layout;
  }
  return layout;
}

/**
 * The brief's stored per-chunk row counts, written with the brief and
 * immutable like it. A brief written without them reads as a layout with no
 * body: the page then sizes its cards from its own estimate, as it does when
 * the read fails.
 */
export function buildDbBriefLayoutQueryOptions(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
) {
  return queryOptions({
    queryKey: ["brief-layout", "db", repoId, prNumber, base, head],
    queryFn: () => readDbBriefLayout(repoId, prNumber, base, head),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: BRIEF_READ_GC_MS,
  });
}

/**
 * The groups a running first brief is written from, read once per attempt:
 * a later attempt may plan others. Until its read lands, an attempt shows
 * what the last one planned for the same head, never for another head.
 */
export function buildPlannedGroupsQueryOptions(
  repoId: string,
  prNumber: number,
  head: string,
  startedAt: string | undefined,
) {
  const headKey = ["planned-groups", repoId, prNumber, head];
  return queryOptions({
    queryKey: [...headKey, startedAt],
    queryFn: (): Promise<PlannedGroupsResponse> =>
      request(
        ProductQueryIds.READ_PLANNED_GROUPS,
        { params: { repoId, prNumber }, query: { head } },
        plannedGroupsSchema,
      ),
    placeholderData: (planned, query) => {
      const isSameHead =
        query !== undefined &&
        hashKey(query.queryKey.slice(0, headKey.length)) === hashKey(headKey);
      return isSameHead ? planned : undefined;
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** A DB-stored Brief artifact for an exact span, immutable once written. */
export function buildDbBriefQueryOptions(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
) {
  return queryOptions({
    queryKey: ["brief", "db", repoId, prNumber, base, head],
    queryFn: () => readDbBrief(repoId, prNumber, base, head),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: BRIEF_READ_GC_MS,
  });
}

function readDbBriefContext(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
): Promise<RepoConfigContext | null> {
  return request(
    ProductQueryIds.READ_BRIEF_CONTEXT,
    { params: { repoId, prNumber }, query: { base, head } },
    briefContextSchema,
  );
}

/**
 * The span's repo-config snapshot, origin plus policy display weights.
 * Best-effort: a failure renders the Brief without source markers or
 * de-emphasis, never blocks it. Immutable per span, like the brief.
 */
export function buildDbBriefContextQueryOptions(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
) {
  return queryOptions({
    queryKey: ["brief-context", "db", repoId, prNumber, base, head],
    queryFn: () => readDbBriefContext(repoId, prNumber, base, head),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60 * 1000,
  });
}

async function readReviewSession(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
  viewerId: string,
): Promise<ReviewSessionPayload> {
  const params = { repoId, prNumber };
  const body = await request(
    ProductQueryIds.READ_REVIEW_SESSION,
    {
      params,
      query: { base, head },
      headers: { [EXPECTED_VIEWER_HEADER]: viewerId },
    },
    jsonBodySchema,
  );
  const parsed = parseReviewSessionPayload(body);
  if (!parsed.ok) {
    // This runs during route-loader SSR prefetch, where the rejection is
    // absorbed into cache state and the UI quietly degrades to read-only.
    // The server side is the only one with an operator to tell.
    (await getSsrWarnSink())?.warn("malformed review-session payload", {
      reason: parsed.error,
    });
    throw buildMalformedError(ProductQueryIds.READ_REVIEW_SESSION, params);
  }
  return parsed.value;
}

/**
 * The reviewer's Review Session on this Brief, read in the route loader so
 * the first paint already carries marks, drafts and dispositions. The read is
 * PURE: it never creates the session row. Live rather than immutable (a CLI
 * write lands in the same session), so it holds only briefly.
 */
export function buildSessionQueryOptions(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
  viewerId: string | undefined,
  reads?: SessionReads,
) {
  return queryOptions({
    queryKey: ["review-session", repoId, prNumber, base, head, viewerId],
    queryFn:
      viewerId === undefined
        ? skipToken
        : () => readReviewSession(repoId, prNumber, base, head, viewerId),
    // Refetch on window focus, so a CLI write made while the tab was in the
    // background appears when the reviewer comes back. No polling and no live
    // channel: the payload scales with reviewer actions, not PR size. The
    // store decides whether a landed read replaces it; composer text is
    // component state and survives either way.
    staleTime: 0,
    // Held while the Brief's store has a write in flight: the store would
    // drop that read anyway.
    refetchOnWindowFocus:
      reads === undefined ? true : () => !reads.hasPendingWrite(),
    // A remount re-reads: the loader's read can be up to its own freshness
    // window old, and the store is derived from the payload, so a cached one
    // would drop everything written since.
    refetchOnMount: "always",
  });
}

/** One Brief's session reads, plus the pending-write check its focus refetch holds on. */
export interface SessionReads extends SessionReadSource {
  hasPendingWrite(): boolean;
}

/**
 * Feeds the session query's fetch start and landed data to the stores that
 * subscribe. The query cache notifies synchronously when a fetch begins, so
 * a store marks the read before any later write can start.
 */
export function createSessionReads(
  queryClient: QueryClient,
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
  viewerId: string | undefined,
): SessionReads {
  const { queryKey } = buildSessionQueryOptions(
    repoId,
    prNumber,
    base,
    head,
    viewerId,
  );
  const queryHash = hashKey(queryKey);
  const listeners = new Set<SessionReadListener>();

  return {
    subscribe(listener) {
      listeners.add(listener);
      const unsubscribeCache = queryClient
        .getQueryCache()
        .subscribe((event) => {
          const ownUpdate =
            event.type === "updated" && event.query.queryHash === queryHash;
          if (!ownUpdate) {
            return;
          }
          if (event.action.type === "fetch") {
            listener.startRead();
            return;
          }
          if (event.action.type !== "success") {
            return;
          }
          const payload = queryClient.getQueryData(queryKey);
          if (payload !== undefined) {
            listener.landRead(payload);
          }
        });
      return () => {
        unsubscribeCache();
        listeners.delete(listener);
      };
    },
    hasPendingWrite: () =>
      [...listeners].some((listener) => listener.hasPendingWrite()),
    requestRead() {
      void queryClient.refetchQueries({
        queryKey,
        exact: true,
        type: "active",
      });
    },
  };
}

function comparisonKey(key: QueryKey, selection: string | undefined): QueryKey {
  return selection ? [...key, selection] : key;
}

function withdrawComparison(
  comparisons: PrComparisons,
  selection: string,
): PrComparisons {
  const { previousBrief, lastReview } = comparisons;
  const previous =
    previousBrief?.kind === "available" &&
    (previousBrief.spanSelection === selection ||
      previousBrief.selection === selection);
  const review =
    lastReview?.kind === "available" &&
    (lastReview.spanSelection === selection ||
      lastReview.selection === selection);
  if (!previous && !review) {
    return comparisons;
  }
  const remaining = { ...comparisons };
  if (previous) {
    delete remaining.previousBrief;
  }
  if (review) {
    delete remaining.lastReview;
  }
  return remaining;
}

function withdrawSelection(
  meta: PrSummary | undefined,
  selection: string,
): PrSummary | undefined {
  if (!meta) {
    return undefined;
  }
  const comparisons =
    meta.comparisons && withdrawComparison(meta.comparisons, selection);
  let changed = comparisons !== meta.comparisons;
  const revisions = meta.revisions?.map((revision) => {
    const remaining = withdrawComparison(revision.comparisons, selection);
    if (remaining === revision.comparisons) {
      return revision;
    }
    changed = true;
    return { ...revision, comparisons: remaining };
  });
  if (!changed) {
    return undefined;
  }
  const updated = { ...meta };
  if (comparisons) {
    updated.comparisons = comparisons;
  }
  if (revisions) {
    updated.revisions = revisions;
  }
  return updated;
}

// Metadata can still advertise the same selection after an upstream diff 404.
// Let normal polling handle further failures instead of remounting in a loop.
const RECOVERY_INTERVAL_MS = 30_000;

async function readComparison<Value>(
  client: QueryClient | undefined,
  repoId: string,
  prNumber: number,
  selection: string | undefined,
  read: Promise<Value>,
): Promise<Value> {
  try {
    return await read;
  } catch (error) {
    if (
      selection &&
      error instanceof ApiError &&
      error.status === HttpStatuses.NOT_FOUND
    ) {
      const meta = buildPrMetaQueryOptions(repoId, prNumber);
      client?.setQueryData(meta.queryKey, (current) =>
        withdrawSelection(current, selection),
      );
      const recovery = [...meta.queryKey, "comparison-recovery", selection];
      const last = client?.getQueryData<number>(recovery);
      const now = Date.now();
      const refresh = last === undefined || now - last >= RECOVERY_INTERVAL_MS;
      if (refresh) {
        client?.setQueryData(recovery, now);
        void client?.invalidateQueries({
          queryKey: meta.queryKey,
          exact: true,
        });
      }
    }
    throw error;
  }
}

async function readDbComparisonMarks(
  repoId: string,
  prNumber: number,
  baselineSha: string,
  headSha: string,
  baselineLabel: ComparisonBaselineLabel,
  baselineIndex: number | null,
  selection?: string,
): Promise<ComparisonMarks> {
  const params = { repoId, prNumber };
  const body = await request(
    ProductQueryIds.READ_MARKS,
    { params, query: { baseline: baselineSha, head: headSha, selection } },
    storedObjectSchema,
  );
  const parsed = parseComparisonMarks({
    ...body,
    baselineLabel,
    baselineIndex,
  });
  if (!parsed.ok) {
    throw buildMalformedError(ProductQueryIds.READ_MARKS, params);
  }
  return parsed.value;
}

/**
 * Comparison marks for a (baseline, head) span, immutable once written.
 * The key is widened to `QueryKey` because these descriptors cross the
 * `BriefComparisonPlan` boundary as plain `UseQueryOptions`, and a narrower
 * inferred key breaks that assignment through queryFn context contravariance.
 *
 * The DB body is coordinates-only, `{ baselineSha, headSha, files }`, because
 * persistence REJECTS `baselineLabel` and `baselineIndex` at write time; both
 * are synthesized here from the comparison this query IS and PR-meta's index,
 * null when the checkpoint SHA was never a briefed head.
 */
export function buildDbComparisonMarksQueryOptions(
  repoId: string,
  prNumber: number,
  baselineSha: string,
  headSha: string,
  baselineLabel: ComparisonBaselineLabel,
  baselineIndex: number | null,
  selection?: string,
) {
  const queryKey: QueryKey = [
    "comparisonMarks",
    "db",
    repoId,
    prNumber,
    baselineLabel,
    baselineSha,
    headSha,
  ];
  return queryOptions({
    queryKey: comparisonKey(queryKey, selection),
    retry: false,
    queryFn: (context) =>
      readComparison(
        context?.client,
        repoId,
        prNumber,
        selection,
        readDbComparisonMarks(
          repoId,
          prNumber,
          baselineSha,
          headSha,
          baselineLabel,
          baselineIndex,
          selection,
        ),
      ),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60 * 1000,
  });
}

async function readDbDelta(
  repoId: string,
  prNumber: number,
  baselineSha: string,
  headSha: string,
  selection?: string,
): Promise<Brief> {
  const params = { repoId, prNumber };
  const body = await requestText(ProductQueryIds.READ_DELTA, {
    params,
    query: { baseline: baselineSha, head: headSha, selection },
  });
  const parsed = parseDeltaBrief(body);
  if (!parsed.ok) {
    throw buildMalformedError(ProductQueryIds.READ_DELTA, params);
  }
  return parsed.value;
}

/**
 * The pre-warmed delta core for (baseline = checkpoint SHA, head), immutable
 * once written. The body is the DELTA artifact shape (`changedGroups`,
 * `baselineSha`, `commentsAddressed`), read by `parseDeltaBrief`.
 * The caller only mounts this when PR-meta said `deltaAvailable`, so a 404
 * here is a real error, not a tier.
 */
export function buildDbDeltaQueryOptions(
  repoId: string,
  prNumber: number,
  baselineSha: string,
  headSha: string,
  selection?: string,
) {
  const queryKey: QueryKey = [
    "delta",
    "db",
    repoId,
    prNumber,
    baselineSha,
    headSha,
  ];
  return queryOptions({
    queryKey: comparisonKey(queryKey, selection),
    retry: false,
    queryFn: (context) =>
      readComparison(
        context?.client,
        repoId,
        prNumber,
        selection,
        readDbDelta(repoId, prNumber, baselineSha, headSha, selection),
      ),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60 * 1000,
  });
}

async function readDbRevisionNarrative(
  repoId: string,
  prNumber: number,
  prevHeadSha: string,
  headSha: string,
  selection?: string,
): Promise<StoredRevisionNarrative> {
  const params = { repoId, prNumber };
  const body = await requestText(ProductQueryIds.READ_NARRATIVE, {
    params,
    query: { prevHead: prevHeadSha, head: headSha, selection },
  });
  const parsed = parseRevisionNarrativeArtifact(body, await getSsrWarnSink());
  if (!parsed.ok) {
    throw buildMalformedError(ProductQueryIds.READ_NARRATIVE, params);
  }
  return parsed.value;
}

/** Revision narrative for (prevHead, head), real narrative or a skip stub. */
export function buildDbRevisionNarrativeQueryOptions(
  repoId: string,
  prNumber: number,
  prevHeadSha: string,
  headSha: string,
  selection?: string,
) {
  const queryKey: QueryKey = [
    "revisionNarrative",
    "db",
    repoId,
    prNumber,
    prevHeadSha,
    headSha,
  ];
  return queryOptions({
    queryKey: comparisonKey(queryKey, selection),
    retry: false,
    queryFn: (context) =>
      readComparison(
        context?.client,
        repoId,
        prNumber,
        selection,
        readDbRevisionNarrative(
          repoId,
          prNumber,
          prevHeadSha,
          headSha,
          selection,
        ),
      ),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60 * 1000,
  });
}

/**
 * `include`, same cookies as the default on this same-origin read, because
 * the first load's `crossorigin="use-credentials"` preload only serves a
 * fetch of the same credentials mode.
 */
function buildPrDiffRequest(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
  selection?: string,
): ApiRequest<typeof ProductQueryIds.READ_DIFF> {
  return {
    params: { repoId, prNumber },
    query: { base, head, selection },
    credentials: "include",
  };
}

/** Never pass the query's own `signal`: consuming it makes a reader's unmount abort the download. */
export function readPrDiff(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
  signal?: AbortSignal,
  selection?: string,
): Promise<string> {
  const args = buildPrDiffRequest(repoId, prNumber, base, head, selection);
  const abortableArgs = signal === undefined ? args : { ...args, signal };
  return requestText(ProductQueryIds.READ_DIFF, abortableArgs);
}

/** The exact path the span diff read fetches, for a preload that must match it. */
export function buildPrDiffPath(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
): string {
  const args = buildPrDiffRequest(repoId, prNumber, base, head);
  return buildPath(ProductQueryIds.READ_DIFF, args);
}

/** Past this many changed files a diff is very large: about the api's 1 MB large-cache line. */
export const LARGE_DIFF_FILE_COUNT = 300;
const LIVE_DIFF_STALE_MS = 60_000;
const DIFF_GC_MS = 30 * 60 * 1000;
const LARGE_DIFF_GC_MS = 5 * 60 * 1000;

/**
 * The span diff (text), never persisted. A span between two full SHAs is
 * fresh for the page's life, as the brief is: the server's answer for it
 * moves only when the pair's marks row lands or is rewritten, which a reload
 * reads. A span naming a branch matches the api's ~60s cache. A very large
 * diff, or one whose size the caller does not know, leaves memory sooner.
 * The key carries the read the caller expects, so a compare cached before a
 * pair's marks landed never answers a revision-span read.
 */
function buildDiffQueryOptions(
  repoId: string,
  prNumber: number,
  span: {
    readonly base: string;
    readonly head: string;
    readonly mode: DiffMode;
    readonly selection?: string | undefined;
  },
  fileCount: number | undefined,
) {
  const { base, head, mode } = span;
  const queryKey: QueryKey = ["pr-diff", repoId, prNumber, base, head, mode];
  const pinned = isFullCommitSha(base) && isFullCommitSha(head);
  const sized = fileCount !== undefined && fileCount <= LARGE_DIFF_FILE_COUNT;
  return queryOptions({
    queryKey: comparisonKey(queryKey, span.selection),
    queryFn: (context) =>
      readComparison(
        context?.client,
        repoId,
        prNumber,
        span.selection,
        readPrDiff(repoId, prNumber, base, head, undefined, span.selection),
      ),
    staleTime: pinned ? Number.POSITIVE_INFINITY : LIVE_DIFF_STALE_MS,
    refetchOnWindowFocus: !pinned,
    refetchOnReconnect: !pinned,
    gcTime: sized ? DIFF_GC_MS : LARGE_DIFF_GC_MS,
  });
}

/** A whole-PR span's diff: GitHub's `base...head` compare. */
export function buildPrDiffQueryOptions(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
  fileCount?: number,
) {
  const span = { base, head, mode: DiffModes.COMPARE };
  return buildDiffQueryOptions(repoId, prNumber, span, fileCount);
}

/** The raw diff between two heads the api serves as their revision span: the PR's own change, rebase noise left out. */
export function buildPrSpanDiffQueryOptions(
  repoId: string,
  prNumber: number,
  base: string,
  head: string,
  selection?: string,
) {
  const span = { base, head, mode: DiffModes.REVISION_SPAN, selection };
  return buildDiffQueryOptions(repoId, prNumber, span, undefined);
}
