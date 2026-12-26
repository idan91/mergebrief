import { useId, useLayoutEffect } from "react";

import type { HeldFocus } from "./types";

/** The toggle id for the row that replaced a block; that toggle takes the focus the block held. */
export function useTakeFocus(heldFocus: HeldFocus): string {
  const toggleId = useId();

  useLayoutEffect(() => {
    if (heldFocus.current) {
      heldFocus.current = false;
      document.getElementById(toggleId)?.focus({ preventScroll: true });
    }
  }, [heldFocus, toggleId]);

  return toggleId;
}
