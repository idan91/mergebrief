import type { QueryClient } from "@tanstack/react-query";

import { countBriefFiles, type Brief } from "@web/features/brief/model";
import {
  buildPrDiffPath,
  buildPrDiffQueryOptions,
  LARGE_DIFF_FILE_COUNT,
  readPrDiff,
} from "../queries";
import type { Span } from "./briefRouteState";

export interface SpanDiffPrefetch {
  repoId: string;
  prNumber: number;
  span: Span;
  /** The router's hover preload, not a navigation. */
  preload: boolean;
  /**
   * The loader's brief read; a hover reads the diff's size off it. A pull
   * request still generating has none, so a hover over it starts nothing.
   */
  brief?: Promise<Brief>;
}

export function isServerRender(): boolean {
  return typeof window === "undefined";
}

interface PullAddress {
  repoId: string;
  prNumber: number;
}

interface WantedPull extends PullAddress {
  opened: boolean;
  /** Ends the diff download a hover over this pull request started. */
  cancelDiff?: () => void;
}

/** The pull request the viewer last pointed at or opened in this tab. */
let wantedPull: WantedPull | undefined;

function getWantedPull(pull: PullAddress): WantedPull | undefined {
  const { repoId, prNumber } = pull;
  const wanted =
    wantedPull?.repoId === repoId && wantedPull.prNumber === prNumber;
  return wanted ? wantedPull : undefined;
}

/**
 * Forgets a pull request that was only hovered, so a brief still loading
 * starts no diff either. One the viewer opened stays.
 */
export function endHoverDiff(): void {
  if (wantedPull?.opened !== false) {
    return;
  }
  wantedPull.cancelDiff?.();
  wantedPull = undefined;
}

function replaceWantedPull({ repoId, prNumber }: PullAddress): WantedPull {
  endHoverDiff();
  wantedPull = { repoId, prNumber, opened: false };
  return wantedPull;
}

/**
 * Runs before every hover preload of a pull request and every navigation to
 * one. A diff only a hover asked for ends once another pull request is
 * wanted; one the viewer opened runs to completion.
 */
export function setWantedPull(pull: PullAddress, preload: boolean): void {
  if (isServerRender()) {
    return;
  }
  const wanted = getWantedPull(pull) ?? replaceWantedPull(pull);
  if (!preload) {
    wanted.opened = true;
  }
}

/** Joins the diff's read when one is running, and then has nothing to cancel. */
function startHoverDiff(
  queryClient: QueryClient,
  wanted: WantedPull,
  span: Span,
  fileCount: number,
): Promise<void> {
  const { repoId, prNumber } = wanted;
  const { base, head } = span;
  const options = buildPrDiffQueryOptions(
    repoId,
    prNumber,
    base,
    head,
    fileCount,
  );
  const { queryKey } = options;

  const queryFn = (): Promise<string> => {
    const controller = new AbortController();
    wanted.cancelDiff = () => {
      const query = queryClient.getQueryCache().find({ queryKey });
      const readers = query?.getObserversCount() ?? 0;
      if (readers > 0) {
        return;
      }
      void queryClient.cancelQueries({ queryKey, exact: true });
      controller.abort();
    };
    return readPrDiff(repoId, prNumber, base, head, controller.signal);
  };
  return queryClient.prefetchQuery({ ...options, queryFn });
}

/**
 * Starts the span diff's read in the browser while the route still loads,
 * so the code does not wait for hydration. Never on the server: the SSR
 * query integration would ship the diff inside the HTML. A hover starts it
 * only for a diff of at most `LARGE_DIFF_FILE_COUNT` files, and only while
 * its pull request is still the wanted one.
 */
export function prefetchSpanDiff(
  queryClient: QueryClient,
  input: SpanDiffPrefetch,
): void {
  if (isServerRender()) {
    return;
  }
  const { repoId, prNumber, span } = input;
  if (!input.preload) {
    void queryClient.prefetchQuery(
      buildPrDiffQueryOptions(repoId, prNumber, span.base, span.head),
    );
    return;
  }
  if (input.brief === undefined) {
    return;
  }

  void input.brief.then(
    (brief) => {
      const fileCount = countBriefFiles(brief);
      const wanted = getWantedPull(input);
      if (wanted === undefined || fileCount > LARGE_DIFF_FILE_COUNT) {
        return undefined;
      }
      return startHoverDiff(queryClient, wanted, span, fileCount);
    },
    () => undefined,
  );
}

/**
 * The span diff's path for the first load's preload link, rendered by the
 * server only: a client navigation reads the diff from the loader instead.
 */
export function readDiffPreloadPath(
  repoId: string,
  prNumber: number,
  span: Span,
): string | undefined {
  if (!isServerRender()) {
    return undefined;
  }
  return buildPrDiffPath(repoId, prNumber, span.base, span.head);
}
