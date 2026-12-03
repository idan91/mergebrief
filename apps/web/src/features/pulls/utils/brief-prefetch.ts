import type { QueryClient } from "@tanstack/react-query";

import {
  buildDbBriefLayoutQueryOptions,
  buildSessionQueryOptions,
} from "../queries";
import type { Span } from "./briefRouteState";

/** How long a prefetched session counts as fresh to the next prefetch. */
const PREFETCHED_SESSION_FRESH_MS = 30_000;

export function prefetchSession(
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
export function prefetchBriefLayout(
  queryClient: QueryClient,
  repoId: string,
  prNumber: number,
  span: Span,
): Promise<void> {
  return queryClient.prefetchQuery(
    buildDbBriefLayoutQueryOptions(repoId, prNumber, span.base, span.head),
  );
}
