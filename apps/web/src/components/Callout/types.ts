import type { PointerEvent } from "react";

/** What the callout a rest opens does once it is open; the wait for it follows the same rule. */
export interface CalloutRestPolicy {
  /** How long a pointer stays on the anchor before the callout opens. */
  readonly delayMs: number;
  /** The open callout closes when the page scrolls, so a scroll ends the wait too. */
  readonly closesOnPageScroll: boolean;
}

export interface CalloutRest {
  /** Starts the rest; `onRest` runs once it is earned, at once while callouts are warm. */
  readonly arm: (event: PointerEvent, onRest: () => void) => void;
  readonly disarm: () => void;
}

/** A callout that hangs from an anchor: a mouse's rest opens it, the caller's own rules place it. */
export interface CalloutAnchor {
  /** What the open callout hangs from; none while it is closed. */
  readonly anchor: Element | undefined;
  /** Opens on `next`, or closes with none; either drops a rest still counting. */
  readonly place: (next: Element | undefined) => void;
  /** Starts a mouse's rest, which opens the callout on `anchor`; a touch or a pen goes through the click. */
  readonly arm: (event: PointerEvent, anchor: Element | undefined) => void;
  readonly disarm: () => void;
}

export interface CalloutHover {
  readonly open: boolean;
  readonly arm: (event: PointerEvent) => void;
  readonly disarm: () => void;
  readonly show: () => void;
  readonly close: () => void;
}

export interface ContentTabStopState {
  /** The scroller should be a tab stop: it overflows or holds focus. */
  readonly tabStop: boolean;
  /** floating-ui has parked the portal's tabbables: focus last left it. */
  readonly portalParked: boolean;
}
