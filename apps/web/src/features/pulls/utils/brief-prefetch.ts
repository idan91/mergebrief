import type { QueryClient } from "@tanstack/react-query";

import { buildExplanationQueryOptions } from "../../brief";
import { buildViewerQueryOptions } from "../../account/queries";
import { ViewerStates } from "../../account/types";
import {
  buildDbBriefContextQueryOptions,
  buildDbBriefLayoutQueryOptions,
  buildDbBriefQueryOptions,
  buildSessionQueryOptions,
} from "../queries";
import type { Span } from "./briefRouteState";
import { isServerRender } from "./diff-prefetch";

/** How long a prefetched session counts as fresh to the next prefetch. */
const PREFETCHED_SESSION_FRESH_MS = 30_000;

/**
 * Limit the wait for optional supporting data on a freshly generated Brief
 * and for repository policy on navigation.
 */
export const SUPPORTING_READS_CAP_MS = 2_000;

/** How long the server holds the page for the optional explanation. */
export const EXPLANATION_READ_CAP_MS = 300;

/**
 * Reads the explanation beside the session. The server waits for it, because
 * a read still running when the HTML is drawn reaches the browser with its
 * answer and hydrates against HTML that lacks it. One that failed or ran past
 * the cap leaves the cache, so the browser reads it after hydration.
 */
async function prefetchExplanation(
  queryClient: QueryClient,
  scope: Parameters<typeof buildExplanationQueryOptions>[0],
): Promise<void> {
  const options = buildExplanationQueryOptions(scope);
  const onServer = isServerRender();
  const kept = { ...options, gcTime: PREFETCHED_SESSION_FRESH_MS };
  // The browser asks a failed read again; the server's page cannot wait for that.
  const read = queryClient.prefetchQuery(
    onServer ? { ...kept, retry: false } : kept,
  );
  if (!onServer) {
    return;
  }
  await settleWithin(read, EXPLANATION_READ_CAP_MS);
  const { queryKey } = options;
  if (queryClient.getQueryData(queryKey) === undefined) {
    queryClient.removeQueries({ queryKey, exact: true });
  }
}

async function prefetchSession(
  queryClient: QueryClient,
  repoId: string,
  prNumber: number,
  span: Span,
): Promise<void> {
  const viewer = await queryClient
    .ensureQueryData({ ...buildViewerQueryOptions(), retry: false })
    .catch(() => undefined);
  if (viewer?.kind !== ViewerStates.SIGNED_IN || viewer.id === undefined) {
    return;
  }
  // The descriptor is stale-immediately so a window-focus refetch picks up a
  // CLI write; the LOADER wants the opposite. Without this override every
  // same-route search write (a filter chip, a View/Compare toggle) would block
  // the router on a session round-trip and dim the screen behind it.
  const session = queryClient.prefetchQuery({
    ...buildSessionQueryOptions(
      repoId,
      prNumber,
      span.base,
      span.head,
      viewer.id,
    ),
    staleTime: PREFETCHED_SESSION_FRESH_MS,
  });
  const explanation = prefetchExplanation(queryClient, {
    repoId,
    prNumber,
    base: span.base,
    head: span.head,
    viewerId: viewer.id,
  });
  await Promise.all([session, explanation]);
}

/**
 * The stored card sizes ride with the brief so the server and the client
 * reserve the same heights on first paint; a brief without them resolves
 * with no body and never fails the loader.
 */
function prefetchBriefLayout(
  queryClient: QueryClient,
  repoId: string,
  prNumber: number,
  span: Span,
): Promise<void> {
  return queryClient.prefetchQuery(
    buildDbBriefLayoutQueryOptions(repoId, prNumber, span.base, span.head),
  );
}

export interface BriefReadsTarget {
  repoId: string;
  prNumber: number;
  span: Span;
}

/**
 * Load policy alongside the session and card sizes so risk badges and
 * generation details already carry their source on the first paint.
 */
export async function prefetchSupportingReads(
  queryClient: QueryClient,
  { repoId, prNumber, span }: BriefReadsTarget,
): Promise<void> {
  const context = queryClient.prefetchQuery({
    ...buildDbBriefContextQueryOptions(repoId, prNumber, span.base, span.head),
    retry: false,
  });
  await Promise.all([
    settleWithin(context, SUPPORTING_READS_CAP_MS),
    prefetchSession(queryClient, repoId, prNumber, span),
    prefetchBriefLayout(queryClient, repoId, prNumber, span),
  ]);
}

/** Settles when `reads` do, or after `capMs` if they have not by then. */
async function settleWithin(
  reads: Promise<unknown>,
  capMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, capMs);
  });
  await Promise.race([reads, cap]);
  clearTimeout(timer);
}

/**
 * Starts the reads a Brief's first paint shows (the brief and its supporting
 * reads). Settles once the brief has landed or failed and the supporting
 * reads have too, or have run past `SUPPORTING_READS_CAP_MS`. Never rejects:
 * the Brief renders each failure its own way.
 */
export async function prefetchBriefReads(
  queryClient: QueryClient,
  target: BriefReadsTarget,
): Promise<void> {
  const { repoId, prNumber, span } = target;
  const supportingReads = prefetchSupportingReads(queryClient, target);
  const briefRead = queryClient.prefetchQuery(
    buildDbBriefQueryOptions(repoId, prNumber, span.base, span.head),
  );

  await Promise.all([
    briefRead,
    settleWithin(supportingReads, SUPPORTING_READS_CAP_MS),
  ]);
}
