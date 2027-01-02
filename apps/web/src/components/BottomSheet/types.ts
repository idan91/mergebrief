import type { MouseEvent, PointerEvent } from "react";
import type { ValueOf } from "types/utils";

export const BottomSheetHeights = {
  HALF: "half",
  FULL: "full",
} as const;

export type BottomSheetHeight = ValueOf<typeof BottomSheetHeights>;

export const BottomSheetDragReleases = {
  /** Far or fast enough downward from half height: the sheet leaves. */
  DISMISS: "dismiss",
  /** The same downward release from full height: back to half. */
  SHRINK: "shrink",
  /** Far or fast enough upward from half height: on to full. */
  EXPAND: "expand",
  /** Anything less: the sheet returns to where the drag found it. */
  SETTLE: "settle",
} as const;

export type BottomSheetDragRelease = ValueOf<typeof BottomSheetDragReleases>;

/** A drag on the sheet's handle as the pointer lets go. */
export interface BottomSheetDragEnd {
  /** Downward travel since the press; upward is negative. */
  readonly offsetPx: number;
  /** Downward speed at the release; upward is negative. */
  readonly velocityPxPerMs: number;
  readonly sheetHeightPx: number;
  readonly height: BottomSheetHeight;
}

/** The sheet's exit: `leave` starts it, and `leaving` holds until the caller's close has run. */
export interface BottomSheetLeave {
  readonly leaving: boolean;
  readonly leave: () => void;
}

/** The handle's drag: its pointer handlers, and whether the sheet is following one now. */
export interface BottomSheetDrag {
  readonly dragging: boolean;
  readonly start: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly move: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly end: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly cancel: (event: PointerEvent<HTMLButtonElement>) => void;
  /** Whether a click on the handle ends a drag; a keyboard click never does. */
  readonly takeDragClick: (event: MouseEvent<HTMLButtonElement>) => boolean;
}
