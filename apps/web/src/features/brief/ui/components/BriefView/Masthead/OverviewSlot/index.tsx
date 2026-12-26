import type { ReactNode } from "react";

import type { HeldFocus } from "../types";
import { useRecordFocus } from "../useRecordFocus";

export interface OverviewSlotProps {
  heldFocus: HeldFocus;
  children: ReactNode;
}

/** The Overview at the head of the page, until an explanation takes its place. */
export function OverviewSlot({ heldFocus, children }: OverviewSlotProps) {
  const slot = useRecordFocus<HTMLDivElement>(heldFocus);

  return <div ref={slot}>{children}</div>;
}
