import type { useInteractions } from "@floating-ui/react";
import { createContext, useContext, type MutableRefObject } from "react";

import type { DropdownRole, DropdownSelection } from "./types";

/** Where a search part reports itself, so its root hands the keys to the part's field. */
export interface DropdownSearchPresence {
  readonly present: boolean;
  readonly setPresent: (present: boolean) => void;
}

/** What the rows and the panel read from a Dropdown root. */
export interface DropdownContextValue {
  readonly role: DropdownRole;
  readonly selection: DropdownSelection | undefined;
  readonly activeIndex: number | null;
  readonly elementsRef: MutableRefObject<(HTMLElement | null)[]>;
  readonly labelsRef: MutableRefObject<(string | null)[]>;
  readonly getItemProps: ReturnType<typeof useInteractions>["getItemProps"];
  /** A ticked row reports its index so a listbox opens on the lowest one. */
  readonly markSelected: (index: number, selected: boolean) => void;
  readonly close: () => void;
  /** Absent on a Menu, which takes no search part. */
  readonly search: DropdownSearchPresence | undefined;
}

export const DropdownContext = createContext<DropdownContextValue | null>(null);

export function useDropdownContext(): DropdownContextValue {
  const value = useContext(DropdownContext);
  if (value === null) {
    throw new Error("Dropdown parts render inside a Dropdown or Menu root");
  }
  return value;
}
