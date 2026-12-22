import {
  useCallback,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
} from "react";

import {
  readNumericCssVar,
  STICKY_STACK_HEIGHT_VAR,
} from "@web/utils/css-vars";
import type { ChunkWindowRegistry } from "./chunk-windows";
import {
  findReadingAnchor,
  isAnchorCurrent,
  readAnchorDrift,
  type ScreenAnchor,
} from "./hold-card-position";
import { CHUNK_WINDOW_INDEX_ATTR } from "./useGroupWindow";

/** Marks the block whose group of rows can hold the reader's place. */
export const PANEL_ROWS_ATTR = "data-panel-rows";

/** Frames the hold keeps correcting after the landing commit: measurement passes resize cards for a few more. */
export const HOLD_FRAMES = 12;

interface Hold {
  release: () => void;
}

function ignoreRelease(): void {}

function listWindowedCards(): Element[] {
  return [...document.querySelectorAll(`[${CHUNK_WINDOW_INDEX_ATTR}]`)];
}

function listPanelRows(): Element[] {
  return [...document.querySelectorAll(`[${PANEL_ROWS_ATTR}] > * > section`)];
}

function recordAnchor(slot: { current: ScreenAnchor | undefined }): void {
  slot.current = findReadingAnchor(
    listPanelRows(),
    listWindowedCards(),
    window.innerHeight,
    window.scrollY,
    readNumericCssVar(STICKY_STACK_HEIGHT_VAR),
  );
}

/**
 * Scrolls the page by the anchor's drift now and on the next frames, until
 * the frames run out, the page leaves the scroll its own corrections set, or
 * the hold is released; `onEnd` reports a hold that ended on its own. The
 * position, not a count of own scrolls, tells them apart: a browser fires one
 * scroll event per frame, so a jump in a correction's frame shares its event.
 */
function startHold(
  anchor: ScreenAnchor,
  releaseCompensation: () => void,
  onEnd: () => void,
): Hold {
  let framesLeft = HOLD_FRAMES;
  let heldScrollY = window.scrollY;
  let frame: number | undefined;
  let released = false;

  const correct = (): void => {
    const drift = readAnchorDrift(anchor);
    if (drift !== 0) {
      window.scrollBy({ top: drift, behavior: "instant" });
      heldScrollY = window.scrollY;
    }
  };
  const stopIfScrolledAway = (): void => {
    if (window.scrollY !== heldScrollY) {
      framesLeft = 0;
    }
  };
  const release = (): void => {
    if (released) {
      return;
    }
    released = true;
    if (frame !== undefined) {
      window.cancelAnimationFrame(frame);
      frame = undefined;
    }
    window.removeEventListener("scroll", stopIfScrolledAway);
    releaseCompensation();
  };
  const tick = (): void => {
    frame = undefined;
    stopIfScrolledAway();
    framesLeft -= 1;
    if (framesLeft <= 0) {
      release();
      onEnd();
      return;
    }
    correct();
    frame = window.requestAnimationFrame(tick);
  };

  window.addEventListener("scroll", stopIfScrolledAway, { passive: true });
  correct();
  frame = window.requestAnimationFrame(tick);
  return { release };
}

/**
 * Whether the page may scroll to keep the anchor. At the top the reviewer is
 * reading the overview: a late explanation must not move it under the sticky
 * toolbar.
 */
function canHold(
  anchor: ScreenAnchor | undefined,
  windows: ChunkWindowRegistry | undefined,
): anchor is ScreenAnchor {
  return (
    window.scrollY > 0 &&
    anchor !== undefined &&
    windows?.isSmoothScrolling() !== true &&
    isAnchorCurrent(anchor, window.scrollY)
  );
}

/**
 * Keeps the row or card on screen in place when the code or an explanation
 * lands. The windows' own compensation is held off meanwhile: twenty groups
 * each correcting against a stale list offset throw the page far away.
 *
 * The returned call settles the drift so far, for a landing that takes two
 * commits: the browser's own anchoring may move the scroll after the first.
 */
export function useHeldCardPosition(
  codePending: boolean,
  windows: ChunkWindowRegistry | undefined,
): () => void {
  const anchor = useRef<ScreenAnchor | undefined>(undefined);
  const wasPending = useRef(codePending);
  const hold = useRef<Hold | undefined>(undefined);
  const landingCompensation = useRef<(() => void) | undefined>(undefined);

  // Before the commit attaches refs, where the windows measure their cards.
  useInsertionEffect(() => {
    const landing = wasPending.current && !codePending;
    if (landing && windows !== undefined) {
      landingCompensation.current?.();
      landingCompensation.current = windows.holdScrollCompensation();
    }
  }, [codePending, windows]);

  useEffect(() => {
    if (!codePending) {
      return;
    }
    const onLayoutChange = () => recordAnchor(anchor);
    window.addEventListener("scroll", onLayoutChange, { passive: true });
    // A thread expanding above the card or a resize moves it without a scroll.
    const layout = new ResizeObserver(onLayoutChange);
    layout.observe(document.body);
    return () => {
      window.removeEventListener("scroll", onLayoutChange);
      layout.disconnect();
    };
  }, [codePending]);

  // A re-render during the hold must not end it, so the hold lives in a ref
  // and only the next landing or the unmount releases it.
  useLayoutEffect(() => {
    const landing = wasPending.current && !codePending;
    wasPending.current = codePending;
    if (codePending) {
      recordAnchor(anchor);
      return;
    }
    if (!landing) {
      return;
    }

    const releaseCompensation = landingCompensation.current ?? ignoreRelease;
    landingCompensation.current = undefined;
    hold.current?.release();
    hold.current = undefined;
    const held = anchor.current;
    anchor.current = undefined;
    if (!canHold(held, windows)) {
      releaseCompensation();
      return;
    }
    hold.current = startHold(held, releaseCompensation, () => {
      hold.current = undefined;
    });
  });

  useEffect(
    () => () => {
      hold.current?.release();
      hold.current = undefined;
      landingCompensation.current?.();
      landingCompensation.current = undefined;
    },
    [],
  );

  return useCallback(() => {
    const held = anchor.current;
    if (held === undefined) {
      return;
    }
    const drift = readAnchorDrift(held);
    const keptByBrowser = Math.abs(drift) < 1;
    if (!keptByBrowser) {
      if (!canHold(held, windows)) {
        return;
      }
      window.scrollBy({ top: drift, behavior: "instant" });
    }
    anchor.current = { ...held, scrollY: window.scrollY };
  }, [windows]);
}
