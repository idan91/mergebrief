import type { QueryClient } from "@tanstack/react-query";

import {
  buildDbBriefLayoutQueryOptions,
  buildDbBriefQueryOptions,
  buildSessionQueryOptions,
} from "../queries";
import type { Span } from "./briefRouteState";

/** How long a prefetched session counts as fresh to the next prefetch. */
const PREFETCHED_SESSION_FRESH_MS = 30_000;

/**
 * How long a finished brief waits for its session and card sizes. The Brief
 * renders without either, so a slow one never keeps a read brief off screen.
 */
export const SUPPORTING_READS_CAP_MS = 2_000;

function prefetchSession(
  queryClient: QueryClient,
  repoId: string,
  prNumber: number,
  span: Span,
): Promise<void> {
  // The descriptor is stale-immediately so a window-focus refetch picks up a
  // CLI write; the LOADER wants the opposite. Without this override every
  // same-route search write (a filter chip, a View/Compare toggle) would block
  // the router on a session round-trip and dim the screen behind it.
  return queryClient.prefetchQuery({
    ...buildSessionQueryOptions(repoId, prNumber, span.base, span.head),
    staleTime: PREFETCHED_SESSION_FRESH_MS,
  });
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
 * Starts the reads a Brief shows beside its brief: its session and its stored
 * card sizes. Never rejects, and the Brief renders without either.
 */
export async function prefetchSupportingReads(
  queryClient: QueryClient,
  { repoId, prNumber, span }: BriefReadsTarget,
): Promise<void> {
  await Promise.all([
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
