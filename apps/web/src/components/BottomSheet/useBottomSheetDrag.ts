import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import { DRAG_SLOP_PX, SHEET_DRAG_PROPERTY, VELOCITY_STALE_MS } from "./consts";
import type {
  BottomSheetDrag,
  BottomSheetDragRelease,
  BottomSheetHeight,
} from "./types";
import { resolveDragRelease } from "./utils";

interface BottomSheetHandleDrag {
  readonly pointerId: number;
  readonly startY: number;
  lastY: number;
  lastAt: number;
  velocityPxPerMs: number;
}

export interface BottomSheetDragParams {
  sheetRef: RefObject<HTMLElement | null>;
  height: BottomSheetHeight;
  onRelease: (release: BottomSheetDragRelease) => void;
}

/**
 * The handle's drag: the sheet follows one pointer downward, and the release
 * decides by distance and speed whether it leaves, changes height or returns.
 * A press that never leaves the slop stays a tap, which the handle's click owns.
 */
export function useBottomSheetDrag({
  sheetRef,
  height,
  onRelease,
}: BottomSheetDragParams): BottomSheetDrag {
  const drag = useRef<BottomSheetHandleDrag | undefined>(undefined);
  const movedPastSlop = useRef(false);
  const [dragging, setDragging] = useState(false);

  // The offset goes in the commit that turns the transition back on: cleared
  // any sooner, the sheet is back at rest before it is allowed to travel.
  useLayoutEffect(() => {
    if (!dragging) {
      sheetRef.current?.style.removeProperty(SHEET_DRAG_PROPERTY);
    }
  }, [dragging, sheetRef]);

  function start(event: PointerEvent<HTMLButtonElement>): void {
    const secondaryButton = event.pointerType === "mouse" && event.button !== 0;
    const pressIgnored = drag.current !== undefined || secondaryButton;
    if (pressIgnored) {
      return;
    }

    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    movedPastSlop.current = false;
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      lastAt: event.timeStamp,
      velocityPxPerMs: 0,
    };
  }

  function move(event: PointerEvent<HTMLButtonElement>): void {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId) {
      return;
    }

    const offsetPx = event.clientY - active.startY;
    const elapsedMs = event.timeStamp - active.lastAt;
    if (elapsedMs > 0) {
      active.velocityPxPerMs = (event.clientY - active.lastY) / elapsedMs;
    }
    active.lastY = event.clientY;
    active.lastAt = event.timeStamp;

    const withinSlop = Math.abs(offsetPx) < DRAG_SLOP_PX;
    const stillTap = withinSlop && !movedPastSlop.current;
    if (stillTap) {
      return;
    }
    movedPastSlop.current = true;
    setDragging(true);
    const pulledPx = Math.max(0, offsetPx);
    sheetRef.current?.style.setProperty(
      SHEET_DRAG_PROPERTY,
      `${String(pulledPx)}px`,
    );
  }

  function finish(
    event: PointerEvent<HTMLButtonElement>,
  ): BottomSheetHandleDrag | undefined {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId) {
      return undefined;
    }

    drag.current = undefined;
    // A drag that ends before its first move was drawn changes no state, so
    // no commit follows to clear what that move wrote.
    if (!dragging) {
      sheetRef.current?.style.removeProperty(SHEET_DRAG_PROPERTY);
    }
    setDragging(false);
    return active;
  }

  function end(event: PointerEvent<HTMLButtonElement>): void {
    const ended = finish(event);
    if (ended === undefined) {
      return;
    }

    const sheet = sheetRef.current;
    if (sheet === null) {
      return;
    }

    if (!movedPastSlop.current) {
      return;
    }

    const heldStill = event.timeStamp - ended.lastAt > VELOCITY_STALE_MS;
    const release = resolveDragRelease({
      offsetPx: event.clientY - ended.startY,
      velocityPxPerMs: heldStill ? 0 : ended.velocityPxPerMs,
      sheetHeightPx: sheet.getBoundingClientRect().height,
      height,
    });
    onRelease(release);
  }

  function cancel(event: PointerEvent<HTMLButtonElement>): void {
    finish(event);
  }

  function takeDragClick(event: MouseEvent<HTMLButtonElement>): boolean {
    const dragClick = movedPastSlop.current && event.detail !== 0;
    movedPastSlop.current = false;
    return dragClick;
  }

  return { dragging, start, move, end, cancel, takeDragClick };
}
