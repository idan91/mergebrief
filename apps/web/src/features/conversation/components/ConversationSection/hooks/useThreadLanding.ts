import {
  REVISION_JUMP_ATTRIBUTE,
  restoreReviewControl,
} from "@web/utils/review-return";
import { useCallback, useEffect, useRef, useState } from "react";

import { prefersReducedMotion } from "@web/utils/motion";
import { claimPageScroll } from "@web/utils/page-scroll-claim";
import type { ThreadRevisionJump } from "../../../wiring";
import type { PrConversation } from "../../../types";
import type { DigestGroup } from "../../../utils/digest";
import type { DigestDisclosure } from "./useDigestDisclosure";
import { markSmoothScroll } from "../utils";

/** Frames to wait for the target's row to render before giving up. */
const LANDING_FRAME_BUDGET = 12;
const FLASH_MS = 1600;
const FLASH_ATTRIBUTE = "data-conversation-flash";

/**
 * The thread a section row holds, written by `ThreadRowView`. A `?thread=`
 * link lands on the row whose value is its thread id.
 */
export const SECTION_THREAD_ATTRIBUTE = "data-conversation-section-thread";

export interface ThreadLandingInput {
  /** The thread a link names, if any. */
  focusThreadId: number | undefined;
  returnTo?: ThreadRevisionJump["returnTo"];
  open: boolean;
  conversation: PrConversation | undefined;
  digest: readonly DigestGroup[];
  revealThread: DigestDisclosure["revealThread"];
  /** Marks the landing's smooth scroll in flight, so a landing hold leaves it alone. */
  beginSmoothScroll: (() => () => void) | undefined;
}

/** Scrolls a thread's digest row to the centre, focuses it and flashes it. */
function landOnRow(
  row: HTMLElement,
  beginSmoothScroll: ThreadLandingInput["beginSmoothScroll"],
): void {
  claimPageScroll();
  // Reduced motion lands instantly; the flash is CSS-gated where styled.
  const smooth = !prefersReducedMotion();
  if (smooth && beginSmoothScroll !== undefined) {
    markSmoothScroll(beginSmoothScroll);
  }
  row.scrollIntoView({
    behavior: smooth ? "smooth" : "auto",
    block: "center",
  });
  (row.querySelector("button") ?? row).focus({ preventScroll: true });

  row.setAttribute(FLASH_ATTRIBUTE, "");
  window.setTimeout(() => row.removeAttribute(FLASH_ATTRIBUTE), FLASH_MS);
}

/**
 * Lands on the thread a link names once its row exists: reveals it, scrolls
 * to it, focuses and flashes it. The target is spent only after its row is
 * found and focused: a hidden row retries on refetch, and a completed target
 * never pulls focus from the reviewer again. Returns a way to land on the
 * same thread once more.
 */
interface ThreadLanding {
  relandInPlace: () => void;
  landOnThread: (threadId: number) => void;
}
export function useThreadLanding(input: ThreadLandingInput): ThreadLanding {
  const { focusThreadId, open, conversation, digest } = input;
  const { revealThread, beginSmoothScroll, returnTo } = input;
  const landedThreadRef = useRef<number | undefined>(undefined);
  const [landingRequest, setLandingRequest] = useState(0);

  useEffect(() => {
    if (focusThreadId === undefined || !open || conversation === undefined) {
      return;
    }
    if (landedThreadRef.current === focusThreadId) {
      return;
    }
    revealThread(focusThreadId, digest);

    let frames = LANDING_FRAME_BUDGET;
    let frame = 0;
    const land = () => {
      const row = document.querySelector<HTMLElement>(
        `[${SECTION_THREAD_ATTRIBUTE}="${focusThreadId}"]`,
      );
      if (row !== null) {
        if (returnTo?.threadId === focusThreadId) {
          const button = row.querySelector<HTMLElement>(
            `[${REVISION_JUMP_ATTRIBUTE}]`,
          );
          if (
            button?.dataset["revisionAnchor"] === returnTo.anchor &&
            button.dataset["revisionJump"] === String(focusThreadId)
          ) {
            landedThreadRef.current = focusThreadId;
            restoreReviewControl(button, returnTo.top);
            return;
          }
        } else {
          landedThreadRef.current = focusThreadId;
          landOnRow(row, beginSmoothScroll);
          return;
        }
      }
      frames -= 1;
      if (frames > 0) {
        frame = window.requestAnimationFrame(land);
      }
    };
    frame = window.requestAnimationFrame(land);
    return () => window.cancelAnimationFrame(frame);
  }, [
    conversation,
    digest,
    focusThreadId,
    open,
    returnTo,
    landingRequest,
    beginSmoothScroll,
    revealThread,
  ]);

  const landOnThread = (threadId: number) => {
    revealThread(threadId, digest);
    window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(
        `[${SECTION_THREAD_ATTRIBUTE}="${threadId}"]`,
      );
      if (row !== null) {
        landOnRow(row, beginSmoothScroll);
      }
    });
  };
  const relandInPlace = useCallback(() => {
    landedThreadRef.current = undefined;
    setLandingRequest((count) => count + 1);
  }, []);
  return { relandInPlace, landOnThread };
}
