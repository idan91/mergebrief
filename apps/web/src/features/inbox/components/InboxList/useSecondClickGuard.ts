import {
  useCallback,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import { DOUBLE_CLICK_MS, DOUBLE_CLICK_REACH_PX } from "./consts";

interface Press {
  readonly at: number;
  readonly x: number;
  readonly y: number;
}

export interface SecondClickGuard {
  /** Notes a press of the pointer; for the list's `onPointerDownCapture`. */
  readonly recordPress: (event: PointerEvent) => void;
  /** Notes that rows moved, so the last press no longer aims at what it hit. */
  readonly recordRowsMoved: () => void;
  /** Stops the click of a press that aimed at a row since moved; for `onClickCapture`. */
  readonly stopSecondClick: (event: MouseEvent) => void;
}

function isSecondPress(
  first: RefObject<Press | undefined>,
  second: Press,
): boolean {
  if (first.current === undefined) {
    return false;
  }
  const { at, x, y } = first.current;
  return (
    second.at - at < DOUBLE_CLICK_MS &&
    Math.hypot(second.x - x, second.y - y) <= DOUBLE_CLICK_REACH_PX
  );
}

/**
 * Lets rows move at once after a click: when they do, a second click at the
 * same spot is the end of a double click and does nothing, so it never acts on
 * the row that moved there. A click from the keyboard or a screen reader
 * presses no pointer and always goes through.
 */
export function useSecondClickGuard(): SecondClickGuard {
  const firstPress = useRef<Press | undefined>(undefined);
  const rowsMoved = useRef(false);
  const stopping = useRef(false);

  const recordPress = useCallback((event: PointerEvent): void => {
    const press = {
      at: performance.now(),
      x: event.clientX,
      y: event.clientY,
    };
    stopping.current = rowsMoved.current && isSecondPress(firstPress, press);
    if (!stopping.current) {
      firstPress.current = press;
      rowsMoved.current = false;
    }
  }, []);

  const recordRowsMoved = useCallback((): void => {
    rowsMoved.current = true;
  }, []);

  const stopSecondClick = useCallback((event: MouseEvent): void => {
    if (stopping.current && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);

  return { recordPress, recordRowsMoved, stopSecondClick };
}
