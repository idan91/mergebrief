// A GitHub sign-in in a window of its own, for a page that must stay open
// while it happens. The page keeps the only handle: the window opens blank,
// loses its link back, and only then loads the sign-in. How it ended comes
// back as a hint over a same-origin channel; the session read is the proof.
import {
  SEPARATE_SIGN_IN_WINDOW,
  SIGN_IN_WINDOW_PARAM,
  type SignInOutcome,
} from "contract";

import { parseSignInOutcome } from "@web/components/SignInEndPage/utils";
import { isRecord } from "@web/utils/typeGuards";
import { SIGN_IN_PATH } from "./sign-in";

const CHANNEL_NAME = "mergebrief.sign-in";
const BLANK_PAGE = "about:blank";
const WINDOW_FEATURES = "popup,width=600,height=760";

const SEPARATE_SIGN_IN_PATH = `${SIGN_IN_PATH}?${SIGN_IN_WINDOW_PARAM}=${SEPARATE_SIGN_IN_WINDOW}`;

/** The sign-in window as the page that opened it holds it. */
export interface SignInWindow {
  /** A hint only: the browser's word that the window is gone. */
  readonly isClosed: () => boolean;
  readonly close: () => void;
}

/**
 * Opens the sign-in in its own window, or a tab where the browser gives
 * one. It must run inside the click that asked, or the browser blocks it;
 * a blocked window answers `undefined`.
 */
export function openSignInWindow(): SignInWindow | undefined {
  const opened = window.open(BLANK_PAGE, "_blank", WINDOW_FEATURES);
  if (opened === null || opened.closed) {
    return undefined;
  }
  // Before the sign-in loads, so no page it passes through can reach this one.
  opened.opener = null;
  const signInUrl = new URL(SEPARATE_SIGN_IN_PATH, window.location.origin);
  opened.location.replace(signInUrl.href);

  return {
    isClosed: () => opened.closed,
    close: () => {
      opened.close();
    },
  };
}

function openChannel(): BroadcastChannel | undefined {
  if (typeof BroadcastChannel === "undefined") {
    return undefined;
  }
  return new BroadcastChannel(CHANNEL_NAME);
}

/** Tells this browser's other windows a separate-window sign-in ended, and how. A browser without the channel says nothing. */
export function announceSignInOutcome(
  outcome: SignInOutcome | undefined,
): void {
  const channel = openChannel();
  if (channel === undefined) {
    return;
  }
  // A BroadcastChannel's postMessage takes no target origin; the rule reads window's.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  channel.postMessage({ outcome });
  channel.close();
}

type SignInOutcomeListener = (outcome: SignInOutcome | undefined) => void;

/**
 * Calls back each time a separate-window sign-in ends; an outcome this
 * bundle does not know reads `undefined`. Any same-origin page can post
 * here, so the outcome is a prompt to read the session, never proof.
 * Answers the stop.
 */
export function listenForSignInOutcome(
  onOutcome: SignInOutcomeListener,
): () => void {
  const channel = openChannel();
  if (channel === undefined) {
    return () => {};
  }
  channel.addEventListener("message", (event: MessageEvent<unknown>) => {
    const outcome = isRecord(event.data) ? event.data["outcome"] : undefined;
    onOutcome(parseSignInOutcome(outcome));
  });
  return () => {
    channel.close();
  };
}
