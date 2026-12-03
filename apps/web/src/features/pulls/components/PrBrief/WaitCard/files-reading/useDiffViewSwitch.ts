import { useLayoutEffect, useRef, useState } from "react";

import type { DiffView, LineOnSide } from "@web/components/DiffRows/types";
import {
  buildLineCellSelector,
  flipDiffView,
  readCellLine,
} from "@web/components/DiffRows/utils";
import { useDiffViewPreference, useSplitWidth } from "@web/features/brief";
import type { DiffViewSwitch, DiffViewSwitchInput } from "./types";
import { findReadLine, resolveDrawnView, toFileRowId } from "./utils";

/** What the reader was on when they switched views, and where it sat on screen. */
interface ViewAnchor {
  fileId: string;
  /** The line being read; absent when the file itself is the anchor. */
  line: LineOnSide | undefined;
  top: number;
}

function readAnchor(path: string | undefined): ViewAnchor | undefined {
  const fileId = path === undefined ? undefined : toFileRowId(path);
  const file = fileId === undefined ? null : document.getElementById(fileId);
  if (fileId === undefined || file === null) {
    return undefined;
  }
  const cell = findReadLine(file);
  const line = cell === undefined ? undefined : readCellLine(cell);
  const held = cell === undefined || line === undefined ? file : cell;

  return { fileId, line, top: held.getBoundingClientRect().top };
}

function findAnchored(anchor: ViewAnchor): Element | null {
  const file = document.getElementById(anchor.fileId);
  if (file === null || anchor.line === undefined) {
    return file;
  }
  const { side, line } = anchor.line;
  return file.querySelector(buildLineCellSelector(side, line));
}

/**
 * The Brief's own diff view preference, switched from the wait page. Pairing
 * changes every open diff's height, so the line being read keeps its place
 * on screen across a switch, before the paint: the file's top when no line
 * of it is on screen.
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
    const held = anchor === undefined ? null : findAnchored(anchor);
    if (anchor === undefined || held === null) {
      return;
    }
    const drift = held.getBoundingClientRect().top - anchor.top;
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
