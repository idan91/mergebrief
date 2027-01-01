import { useCallback, useState } from "react";

/** Below this the two halves cannot hold a line each; the table reads unified. */
export const SPLIT_MIN_WIDTH_PX = 500;

export type WrapperRef = (node: HTMLElement | null) => (() => void) | undefined;

export interface SplitWidth {
  /** Attach to a plain wrapper around the viewport; the diff may arrive late. */
  attachWrapper: WrapperRef;
  wideEnough: boolean;
}

export interface SplitWidthOptions {
  /**
   * Also measure the wrapper as it attaches, so the answer is right before
   * the first paint and nothing is drawn for a width the wrapper lacks. Costs
   * a layout read per attach, so a page of many wrappers leaves it off.
   */
  measuresOnAttach?: boolean;
}

/** Reports the node's width a frame after each resize; the returned function stops it. */
function watchWidth(
  node: HTMLElement,
  onWidth: (width: number) => void,
): () => void {
  // The state flip relayouts the table inside the observer's own loop,
  // which the browser reports as undelivered notifications; a frame
  // later it is an ordinary update.
  let frame = 0;
  const observer = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? node.clientWidth;
    // A hidden wrapper measures zero. Focus mode hides every group but
    // one, and each group's zero would flip the shown one to unified.
    if (width === 0) {
      return;
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      onWidth(width);
    });
  });
  observer.observe(node);

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

/**
 * Whether the wrapper is wide enough for two sides. Observes a plain wrapper,
 * never the viewport: under `content-visibility: auto` the viewport reports
 * zero while it is skipped. Reads wide until the first measurement so SSR and
 * the first client pass agree. The observer lives in the ref callback so it
 * arms when the wrapper attaches and costs no render.
 */
export function useSplitWidth(
  enabled: boolean,
  { measuresOnAttach = false }: SplitWidthOptions = {},
): SplitWidth {
  const [wideEnough, setWideEnough] = useState(true);

  const attachWrapper = useCallback<WrapperRef>(
    (node) => {
      if (!enabled || node === null || typeof ResizeObserver === "undefined") {
        return undefined;
      }
      const readWidth = (width: number) => {
        setWideEnough(width >= SPLIT_MIN_WIDTH_PX);
      };
      const stopWatching = watchWidth(node, readWidth);
      // A state set in a ref callback renders again before the paint. The
      // box is read in fractions, as the observer reads it: a whole-pixel
      // width rounds a list half a pixel under the minimum up to it. A
      // hidden wrapper measures zero, and is left to its first resize.
      const attachedWidth = measuresOnAttach
        ? node.getBoundingClientRect().width
        : 0;
      if (attachedWidth > 0) {
        readWidth(attachedWidth);
      }
      return stopWatching;
    },
    [enabled, measuresOnAttach],
  );

  return { attachWrapper, wideEnough };
}
