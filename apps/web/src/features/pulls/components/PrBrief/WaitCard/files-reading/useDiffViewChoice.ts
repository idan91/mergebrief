import { useLayoutEffect, useRef, useState } from "react";

import type { DiffView, LineOnSide } from "@web/components/DiffRows/types";
import {
  buildLineCellSelector,
  flipDiffView,
  readCellLine,
} from "@web/components/DiffRows/utils";
import { useDiffViewPreference, useSplitWidth } from "@web/features/brief";
import type { DiffViewChoice, DiffViewChoiceInput } from "./types";
import { findReadLine, resolveDrawnView, toFileRowId } from "./utils";

/** What the reader was on when they switched views, and where it sat on screen. */
interface ViewAnchor {
  fileId: string;
  /** The line being read; absent when the file's end is the anchor. */
  line: LineOnSide | undefined;
  edge: number;
}

/**
 * A line is held by its top. A file with no line under its pinned row is at
 * its end, and is held by its bottom: its top stays where it is while the
 * file changes height, and everything after the file would move.
 */
function readHeldEdge(held: Element, line: LineOnSide | undefined): number {
  const box = held.getBoundingClientRect();
  return line === undefined ? box.bottom : box.top;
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

  return { fileId, line, edge: readHeldEdge(held, line) };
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
 * on screen across a switch, before the paint: the file's end when no line
 * of it is left under its pinned row.
 */
export function useDiffViewChoice({
  search,
  clearDiffParam,
  current,
  listed,
}: DiffViewChoiceInput): DiffViewChoice {
  const { view: chosen, setView } = useDiffViewPreference({
    search,
    clearDiffParam,
  });
  // Measured under either view, so a switch already knows whether two sides
  // fit, and as the list attaches, so no switch or key hint shows for a frame
  // on a list too narrow for it.
  const { attachWrapper, wideEnough } = useSplitWidth(true, {
    measuresOnAttach: true,
  });
  const [viewNotice, setViewNotice] = useState<DiffView>();
  const anchorRef = useRef<ViewAnchor>(undefined);
  const viewTarget = flipDiffView(chosen);
  const canSwitchView = listed && wideEnough;

  const toggleView = () => {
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
    const drift = readHeldEdge(held, anchor.line) - anchor.edge;
    if (drift !== 0) {
      window.scrollBy({ top: drift, behavior: "instant" });
    }
  }, [chosen]);

  return {
    view: resolveDrawnView(chosen, wideEnough),
    viewTarget,
    fitsTwoSides: wideEnough,
    canSwitchView,
    toggleView,
    viewNotice,
    listWidthRef: attachWrapper,
  };
}
