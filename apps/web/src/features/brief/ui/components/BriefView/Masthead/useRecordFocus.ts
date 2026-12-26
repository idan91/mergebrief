import { useLayoutEffect, useRef, type RefObject } from "react";

import type { HeldFocus } from "./types";

/**
 * Records whether the block this ref marks takes the focus with it when it
 * leaves. A leaving component's layout cleanup runs while its nodes are still
 * in the document, the last moment the focus can be read.
 */
export function useRecordFocus<Block extends HTMLElement>(
  heldFocus: HeldFocus,
): RefObject<Block | null> {
  const block = useRef<Block>(null);

  useLayoutEffect(() => {
    const node = block.current;
    heldFocus.current = false;
    return () => {
      heldFocus.current = node?.contains(document.activeElement) === true;
    };
  }, [heldFocus]);

  return block;
}
