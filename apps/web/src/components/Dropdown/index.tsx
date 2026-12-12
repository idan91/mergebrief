import { useInteractions, type ElementProps } from "@floating-ui/react";
import { useMemo, useState, type ReactNode } from "react";

import { PopoverContext, type PopoverContextValue } from "../Popover/context";
import { PopoverTrigger } from "../Popover/Trigger";
import { PopoverFocusTargets } from "../Popover/types";
import { usePopover, type PopoverOptions } from "../Popover/usePopover";
import { DropdownContent } from "./Content";
import {
  DropdownContext,
  type DropdownContextValue,
  type DropdownSearchPresence,
} from "./context";
import { DropdownFieldTrigger } from "./FieldTrigger";
import { DropdownGroup } from "./Group";
import { DropdownItem } from "./Item";
import { DropdownLabel } from "./Label";
import { DropdownSearch } from "./Search";
import { DropdownSeparator } from "./Separator";
import {
  DropdownRoles,
  type DropdownMultipleSelection,
  type DropdownSingleSelection,
} from "./types";
import { useDropdownList } from "./useDropdownList";
import { readSelection } from "./utils";

type DropdownPopoverOptions = Omit<PopoverOptions, "focusOnOpen">;

export interface DropdownSingleProps
  extends DropdownPopoverOptions, DropdownSingleSelection {
  children: ReactNode;
}

export interface DropdownMultipleProps
  extends DropdownPopoverOptions, DropdownMultipleSelection {
  children: ReactNode;
}

export type DropdownProps = DropdownSingleProps | DropdownMultipleProps;

/**
 * The select: a listbox beside its trigger. One value closes on choice and
 * returns focus to the trigger; many keep the panel open and toggle. Arrows
 * wrap, Home and End jump, typing jumps to a label, Escape closes. With a
 * `Dropdown.Search` in its content the panel is a dialog instead: focus sits
 * in the part's field, which owns the keys and the rows.
 */
function DropdownRoot(props: DropdownProps) {
  const popover = usePopover({
    placement: props.placement,
    offsetPx: props.offsetPx,
    portal: props.portal,
    focusOnOpen: PopoverFocusTargets.LIST,
  });
  const [searchPresent, setSearchPresent] = useState(false);
  const list = useDropdownList(popover.context, {
    role: DropdownRoles.LISTBOX,
    searchable: searchPresent,
  });
  const selection = readSelection(props);
  const panelTakesMany = selection.multiple === true && !searchPresent;
  const multiselectable: ElementProps = {
    floating: { "aria-multiselectable": panelTakesMany ? true : undefined },
  };
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions(
    [...popover.interactions, ...list.interactions, multiselectable],
  );
  const popoverValue = useMemo<PopoverContextValue>(
    () => ({ ...popover, getReferenceProps, getFloatingProps }),
    [popover, getReferenceProps, getFloatingProps],
  );
  const { activeIndex, elementsRef, labelsRef, markSelected } = list;
  const { close } = popover;
  const search = useMemo<DropdownSearchPresence>(
    () => ({ present: searchPresent, setPresent: setSearchPresent }),
    [searchPresent],
  );
  const dropdownValue = useMemo<DropdownContextValue>(
    () => ({
      role: DropdownRoles.LISTBOX,
      selection,
      activeIndex,
      elementsRef,
      labelsRef,
      getItemProps,
      markSelected,
      close,
      search,
    }),
    [
      selection,
      activeIndex,
      elementsRef,
      labelsRef,
      getItemProps,
      markSelected,
      close,
      search,
    ],
  );

  return (
    <PopoverContext.Provider value={popoverValue}>
      <DropdownContext.Provider value={dropdownValue}>
        {props.children}
      </DropdownContext.Provider>
    </PopoverContext.Provider>
  );
}

export const Dropdown = Object.assign(DropdownRoot, {
  Trigger: PopoverTrigger,
  FieldTrigger: DropdownFieldTrigger,
  Content: DropdownContent,
  Item: DropdownItem,
  Group: DropdownGroup,
  Label: DropdownLabel,
  Separator: DropdownSeparator,
  Search: DropdownSearch,
});
