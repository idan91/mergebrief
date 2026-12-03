import { useLayoutEffect, useRef, useState } from "react";

import type { DiffView } from "@web/components/DiffRows/types";
import { useDiffViewPreference, useSplitWidth } from "@web/features/brief";
import type { DiffViewSwitch, DiffViewSwitchInput } from "./types";
import { flipDiffView, resolveDrawnView, toFileRowId } from "./utils";

/** Where a file's row sat on screen when the reader switched views. */
interface ViewAnchor {
  rowId: string;
  top: number;
}

function readAnchor(path: string | undefined): ViewAnchor | undefined {
  if (path === undefined) {
    return undefined;
  }
  const rowId = toFileRowId(path);
  const row = document.getElementById(rowId);

  return row === null
    ? undefined
    : { rowId, top: row.getBoundingClientRect().top };
}

/**
 * The Brief's own diff view preference, switched from the wait page. Pairing
 * changes every open diff's height, so the file being read keeps its place
 * on screen across a switch, before the paint.
 */
export function useDiffViewSwitch({
  search,
  clearDiffParam,
  current,
  listed,
}: DiffViewSwitchInput): DiffViewSwitch {
  const { view: chosen, setView } = useDiffViewPreference({
    search,
    clearDiffParam,
  });
  // Measured under either view, so a switch already knows whether two sides fit.
  const { attachWrapper, wideEnough } = useSplitWidth(true);
  const [viewNotice, setViewNotice] = useState<DiffView>();
  const anchorRef = useRef<ViewAnchor>(undefined);
  const viewTarget = flipDiffView(chosen);
  const canSwitchView = listed && wideEnough;

  const toggleView = () => {
    // The key follows the button: a choice the page cannot draw is not stored or announced.
    if (!canSwitchView) {
      return;
    }
    anchorRef.current = readAnchor(current);
    setView(viewTarget);
    setViewNotice(viewTarget);
  };

  // Keyed on the choice, not the drawn view: an anchor a switch left unused
  // must never move the page on a later one.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = undefined;
    const row =
      anchor === undefined ? null : document.getElementById(anchor.rowId);
    if (anchor === undefined || row === null) {
      return;
    }
    const drift = row.getBoundingClientRect().top - anchor.top;
    if (drift !== 0) {
      window.scrollBy({ top: drift, behavior: "instant" });
    }
  }, [chosen]);

  return {
    view: resolveDrawnView(chosen, wideEnough),
    viewTarget,
    canSwitchView,
    toggleView,
    viewNotice,
    listWidthRef: attachWrapper,
  };
}
