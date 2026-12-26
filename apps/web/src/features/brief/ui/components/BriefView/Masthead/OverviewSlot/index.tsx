import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

export interface OverviewSlotProps {
  /** Set when the slot leaves the page with the focus inside it. */
  heldFocus: RefObject<boolean>;
  children: ReactNode;
}

/** The Overview at the head of the page, until an explanation takes its place. */
export function OverviewSlot({ heldFocus, children }: OverviewSlotProps) {
  const slot = useRef<HTMLDivElement>(null);

  // A leaving component's layout cleanup runs while its nodes are still in the
  // document, the last moment the focus can be read.
  useLayoutEffect(() => {
    const node = slot.current;
    heldFocus.current = false;
    return () => {
      heldFocus.current = node?.contains(document.activeElement) === true;
    };
  }, [heldFocus]);

  return <div ref={slot}>{children}</div>;
}
