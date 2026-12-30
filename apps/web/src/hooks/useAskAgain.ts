import { useEffect } from "react";

import { QUICK_READ, type ApiFetchInit } from "../data/apiFetch";
import { useCommittedRef } from "./useCommittedRef";

/**
 * The wait before each new ask, counted from the failure before it. Together
 * they reach every outage a waiting read outlasts, and about as soon.
 */
export const ASK_AGAIN_DELAYS_MS: readonly number[] = [
  1_000, 6_000, 3_000, 6_000,
];

/** Asks once more; resolves true when GitHub still did not answer. Aborted once the screen is gone. */
export type AskAgain = (
  init: ApiFetchInit,
  signal: AbortSignal,
) => Promise<boolean>;

/**
 * Keeps asking for a read the api gave up on early, until it arrives, GitHub
 * starts limiting requests or the asks run out. The last ask waits as long as
 * any other read, so the asks end by themselves. For reads only.
 */
export function useAskAgain(gaveUpEarly: boolean, ask: AskAgain): void {
  const askRef = useCommittedRef(ask);

  useEffect(() => {
    if (!gaveUpEarly) {
      return undefined;
    }
    const screen = new AbortController();
    let timer: number | undefined;

    async function askNow(laterDelaysMs: readonly number[]): Promise<void> {
      const init = laterDelaysMs.length === 0 ? {} : QUICK_READ;
      const isUnanswered = await askRef.current(init, screen.signal);
      if (isUnanswered && !screen.signal.aborted) {
        askLater(laterDelaysMs);
      }
    }
    function askLater([delayMs, ...laterDelaysMs]: readonly number[]): void {
      if (delayMs === undefined) {
        return;
      }
      timer = window.setTimeout(() => {
        void askNow(laterDelaysMs);
      }, delayMs);
    }

    askLater(ASK_AGAIN_DELAYS_MS);
    return () => {
      screen.abort();
      window.clearTimeout(timer);
    };
  }, [gaveUpEarly, askRef]);
}
