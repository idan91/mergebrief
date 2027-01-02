import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { useAnnouncer } from "@web/hooks/useAnnouncer";
import { isFocusLost } from "@web/utils/main-content";
import type { DiffQueryState, DiffRetryLandingWithRelease } from "./types";
import { isRetryFailed, readDiffFetchRetry } from "./utils";

/**
 * The surface's side of a timeout retry. When the notice left holding focus
 * and the read then settles, on the body or on an error it offers no retry
 * for, focus moves to `findTarget`'s element and the status line says which.
 * A retry that times out again keeps the notice, so focus stays on its button.
 * A surface with something else a new read removes calls `releaseFocus` for it.
 * A surface that takes the notice away while a read runs passes `findRetry`:
 * when that read times out too, the focus it released goes to the button
 * `findRetry` finds, and the notice announces itself.
 */
export function useDiffRetryLanding(
  query: DiffQueryState,
  findTarget: () => HTMLElement | null,
  findRetry?: () => HTMLElement | null,
): DiffRetryLandingWithRelease {
  const { t } = useTranslation();
  const { text, announce } = useAnnouncer();
  const focusReleased = useRef(false);
  const findTargetRef = useRef(findTarget);
  const findRetryRef = useRef(findRetry);
  const landed = query.data !== undefined;

  useEffect(() => {
    findTargetRef.current = findTarget;
    findRetryRef.current = findRetry;
  });

  // One identity for the surface's life: a ref callback is keyed on it.
  const releaseFocus = useCallback(() => {
    focusReleased.current = true;
  }, []);
  const retry = readDiffFetchRetry(query, releaseFocus);
  const failed = isRetryFailed(query, retry);
  const timedOut = retry !== undefined && !retry.pending;

  useEffect(() => {
    const settled = landed || failed;
    const findNoticeRetry = timedOut ? findRetryRef.current : undefined;
    const backOnNotice = findNoticeRetry !== undefined;
    if (!focusReleased.current || !(settled || backOnNotice)) {
      return;
    }
    focusReleased.current = false;
    const findNext = settled ? findTargetRef.current : findNoticeRetry;
    if (isFocusLost(document.activeElement)) {
      findNext?.()?.focus({ preventScroll: true });
    }
    if (settled) {
      announce(
        t(landed ? "brief.diff.timeoutLanded" : "brief.diff.timeoutFailed"),
      );
    }
  }, [announce, failed, landed, timedOut, t]);

  return { retry, releaseFocus, announcement: text };
}
