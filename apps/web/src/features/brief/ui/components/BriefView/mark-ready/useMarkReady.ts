// Success never clears the own-draft UI locally: the injected action awaits the
// pr-view invalidation, so the affordances leave when the refreshed PrView lands.
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { MarkReadyAction } from "../../../../model/types";
import { MARK_READY_COPY_KEYS } from "./consts";

export interface UseMarkReadyInput {
  /** The DB route's transport (+ pr-view invalidation); `undefined` = unavailable. */
  action: MarkReadyAction | undefined;
  /** Page-level live-region channel (the toast) for success and failure copy. */
  announce: (message: string) => void;
}

export interface UseMarkReadyValue {
  pending: boolean;
  markReady: () => void;
}

export function useMarkReady(input: UseMarkReadyInput): UseMarkReadyValue {
  const { action, announce } = input;
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  // Synchronous double-click guard: state updates are async, a ref is not.
  const inFlight = useRef(false);

  const markReady = useCallback(() => {
    if (action === undefined || inFlight.current) {
      return;
    }
    inFlight.current = true;
    setPending(true);
    void (async () => {
      try {
        const result = await action();
        announce(t(MARK_READY_COPY_KEYS[result.kind]));
      } catch (error) {
        console.error("mark-ready failed", error);
        announce(t("pulls.markReady.failed"));
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    })();
  }, [action, announce, t]);

  return { pending, markReady };
}
