import { HISTORY_KEY } from "@web/utils/review-return";
import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { NavigateSearch } from "@web/features/brief";
import { buildPrSearch } from "../../search";
import type { PrBriefSearch } from "../../search/types";
import type {
  DbTimelinePoint,
  DbTimelineSelection,
} from "../../utils/dbTimeline";
import type { RevisionWrites } from "./types";
import {
  buildRevisionSpansKey,
  findJumpRevision,
  parseRevisionSpansKey,
  readPinnedRev,
  shouldPinRev,
} from "./utils";

interface ThreadReturn {
  key: string;
  source: string;
  threadId: number;
  anchor: string;
  top: number;
}

const RETURN_LIMIT = 20;

function useThreadReturn() {
  const router = useRouter();
  const points = useRef<ThreadReturn[]>([]);
  const [returned, setReturned] = useState<ThreadReturn>();
  useEffect(() => {
    return router.history.subscribe(({ location }) => {
      const key = location.state[HISTORY_KEY];
      setReturned(points.current.findLast((point) => point.key === key));
    });
  }, [router]);
  const remember = useCallback(
    (source: string, anchor: string, threadId: number) => {
      const key = router.history.location.state[HISTORY_KEY];
      const control = document.activeElement;
      if (
        !key ||
        !(control instanceof HTMLElement) ||
        control.dataset["revisionJump"] !== String(threadId)
      ) {
        return;
      }
      const top = control.getBoundingClientRect().top;
      points.current.push({ key, source, anchor, threadId, top });
      if (points.current.length > RETURN_LIMIT) {
        points.current.shift();
      }
    },
    [router],
  );
  return { remember, returned };
}

/**
 * The revision moves. A jump target (`thread`, `l`) is spent once a
 * revision is chosen, and a legacy span never survives a write. A revision
 * is a lateral move, so no scroll reset.
 */
export function useRevisionWrites(
  search: PrBriefSearch,
  navigate: NavigateSearch<PrBriefSearch>,
  timeline: DbTimelineSelection | undefined,
): RevisionWrites {
  const goToNewest = useCallback(() => {
    void navigate({
      search: (previous) =>
        buildPrSearch(previous, {
          rev: undefined,
          head: undefined,
          base: undefined,
          thread: undefined,
          l: undefined,
        }),
      replace: false,
      resetScroll: false,
    });
  }, [navigate]);

  const selectRevision = useCallback(
    (point: DbTimelinePoint) => {
      void navigate({
        search: (previous) =>
          buildPrSearch(previous, {
            rev: point.headIndex,
            head: undefined,
            base: undefined,
            thread: undefined,
            l: undefined,
          }),
        replace: false,
        resetScroll: false,
      });
    },
    [navigate],
  );

  const spansKey = buildRevisionSpansKey(timeline);
  const currentHeadSha = timeline?.selected.headSha;
  const { remember, returned } = useThreadReturn();
  const returnTo = returned?.source === currentHeadSha ? returned : undefined;
  const revisionJump = useMemo(() => {
    const timelineMissing =
      spansKey === undefined || currentHeadSha === undefined;
    if (timelineMissing) {
      return undefined;
    }
    const spans = parseRevisionSpansKey(spansKey);

    return {
      knownHeads: new Set(spans.map((span) => span.headSha)),
      currentHeadSha,
      returnTo,
      onJump: (anchorSha: string, threadId: number) => {
        remember(currentHeadSha, anchorSha, threadId);
        const rev = findJumpRevision(spans, anchorSha);
        void navigate({
          search: (previous) =>
            buildPrSearch(previous, {
              rev,
              head: undefined,
              base: undefined,
              l: undefined,
              view: undefined,
              focus: undefined,
              thread: threadId,
            }),
          replace: false,
          resetScroll: false,
        });
      },
    };
  }, [currentHeadSha, navigate, spansKey, remember, returnTo]);

  usePinnedRev(search, navigate, readPinnedRev(timeline));

  return { goToNewest, selectRevision, revisionJump };
}

/**
 * Pins the selected revision into the URL: a bare or legacy-span link is
 * rewritten to its `rev`, replacing the entry. A degraded request stays as
 * the reviewer followed it; the page shows latest with a note.
 */
function usePinnedRev(
  search: PrBriefSearch,
  navigate: NavigateSearch<PrBriefSearch>,
  pinnedRev: number | undefined,
): void {
  const { rev, head, base } = search;

  useEffect(() => {
    if (!shouldPinRev({ rev, head, base }, pinnedRev)) {
      return;
    }
    void navigate({
      search: (previous) =>
        buildPrSearch(previous, {
          rev: pinnedRev,
          head: undefined,
          base: undefined,
        }),
      replace: true,
    });
  }, [base, head, navigate, pinnedRev, rev]);
}
