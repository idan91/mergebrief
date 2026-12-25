import { useCallback, useRef } from "react";

import { DOUBLE_CLICK_MS } from "./consts";

export interface AfterPress {
  /** Notes a press of the pointer. */
  readonly recordPress: () => void;
  /** Runs a change that moves rows, at once or when the last press is a double click old. */
  readonly runAfterPress: (change: () => void) => void;
}

/**
 * Holds row moves while a second click may still follow the first, so the
 * second never lands on another row. Changes run in the order they came; the
 * keyboard presses no pointer and waits for nothing. A held change outlives
 * the list, which it does not touch: it moves rows in the query cache.
 */
export function useAfterPress(): AfterPress {
  const lastPressAt = useRef(Number.NEGATIVE_INFINITY);
  const held = useRef<(() => void)[]>([]);
  const waiting = useRef(false);

  const recordPress = useCallback((): void => {
    lastPressAt.current = performance.now();
  }, []);

  const runAfterPress = useCallback((change: () => void): void => {
    function runHeld(): void {
      const waitMs = lastPressAt.current + DOUBLE_CLICK_MS - performance.now();
      waiting.current = waitMs > 0;
      if (waiting.current) {
        window.setTimeout(runHeld, waitMs);
        return;
      }
      for (const run of held.current.splice(0)) {
        run();
      }
    }

    held.current.push(change);
    if (!waiting.current) {
      runHeld();
    }
  }, []);

  return { recordPress, runAfterPress };
}
