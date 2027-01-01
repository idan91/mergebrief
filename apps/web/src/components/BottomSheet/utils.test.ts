// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  DISMISS_DISTANCE_RATIO,
  EXPAND_DISTANCE_PX,
  FLICK_VELOCITY_PX_PER_MS,
} from "./consts";
import {
  BottomSheetDragReleases,
  BottomSheetHeights,
  type BottomSheetDragEnd,
} from "./types";
import { hasReaderFocusedElsewhere, resolveDragRelease } from "./utils";

const SHEET_HEIGHT_PX = 400;
const DISMISS_DISTANCE_PX = SHEET_HEIGHT_PX * DISMISS_DISTANCE_RATIO;
const FLICK = FLICK_VELOCITY_PX_PER_MS * 2;

function makeDragEnd(
  overrides: Partial<BottomSheetDragEnd>,
): BottomSheetDragEnd {
  return {
    offsetPx: 0,
    velocityPxPerMs: 0,
    sheetHeightPx: SHEET_HEIGHT_PX,
    height: BottomSheetHeights.HALF,
    ...overrides,
  };
}

describe("resolveDragRelease", () => {
  it("dismisses a half sheet pulled past a quarter of its height", () => {
    const release = resolveDragRelease(
      makeDragEnd({ offsetPx: DISMISS_DISTANCE_PX + 1 }),
    );

    expect(release).toBe(BottomSheetDragReleases.DISMISS);
  });

  it("returns a half sheet released short of that, with no speed", () => {
    const release = resolveDragRelease(
      makeDragEnd({ offsetPx: DISMISS_DISTANCE_PX }),
    );

    expect(release).toBe(BottomSheetDragReleases.SETTLE);
  });

  it("dismisses on a short downward flick", () => {
    const release = resolveDragRelease(
      makeDragEnd({ offsetPx: 12, velocityPxPerMs: FLICK }),
    );

    expect(release).toBe(BottomSheetDragReleases.DISMISS);
  });

  it("takes a full sheet down to half first, never straight out", () => {
    const pulled = resolveDragRelease(
      makeDragEnd({
        offsetPx: SHEET_HEIGHT_PX,
        height: BottomSheetHeights.FULL,
      }),
    );
    const flicked = resolveDragRelease(
      makeDragEnd({
        offsetPx: 12,
        velocityPxPerMs: FLICK,
        height: BottomSheetHeights.FULL,
      }),
    );

    expect(pulled).toBe(BottomSheetDragReleases.SHRINK);
    expect(flicked).toBe(BottomSheetDragReleases.SHRINK);
  });

  it("raises a half sheet pushed or flicked upward", () => {
    const pushed = resolveDragRelease(
      makeDragEnd({ offsetPx: -EXPAND_DISTANCE_PX - 1 }),
    );
    const flicked = resolveDragRelease(
      makeDragEnd({ offsetPx: -6, velocityPxPerMs: -FLICK }),
    );

    expect(pushed).toBe(BottomSheetDragReleases.EXPAND);
    expect(flicked).toBe(BottomSheetDragReleases.EXPAND);
  });

  it("leaves a full sheet full on an upward push", () => {
    const release = resolveDragRelease(
      makeDragEnd({
        offsetPx: -SHEET_HEIGHT_PX,
        height: BottomSheetHeights.FULL,
      }),
    );

    expect(release).toBe(BottomSheetDragReleases.SETTLE);
  });

  it("ignores a flick against the way the sheet was dragged", () => {
    const release = resolveDragRelease(
      makeDragEnd({ offsetPx: 12, velocityPxPerMs: -FLICK }),
    );

    expect(release).toBe(BottomSheetDragReleases.SETTLE);
  });
});

function appendLeavingSheet(): HTMLElement {
  const sheet = document.createElement("div");
  sheet.setAttribute("role", "dialog");
  sheet.dataset["state"] = "closing";
  sheet.setAttribute("inert", "");
  document.body.append(sheet);
  return sheet;
}

function focusNewControlIn(parent: HTMLElement): void {
  const control = document.createElement("button");
  parent.append(control);
  control.focus();
}

describe("hasReaderFocusedElsewhere", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("holds once a control beside a leaving sheet has focus", () => {
    appendLeavingSheet();
    focusNewControlIn(document.body);

    expect(hasReaderFocusedElsewhere()).toBe(true);
  });

  it("does not hold while no sheet is leaving", () => {
    focusNewControlIn(document.body);

    expect(hasReaderFocusedElsewhere()).toBe(false);
  });

  it("does not hold while the page itself has focus", () => {
    appendLeavingSheet();

    expect(hasReaderFocusedElsewhere()).toBe(false);
  });

  it("does not hold for a focus the leaving sheet still has", () => {
    focusNewControlIn(appendLeavingSheet());

    expect(hasReaderFocusedElsewhere()).toBe(false);
  });
});
