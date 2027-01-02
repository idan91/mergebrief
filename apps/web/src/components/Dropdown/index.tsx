import { useInteractions, type ElementProps } from "@floating-ui/react";
import { useMemo, useState, type ReactNode } from "react";

import { PopoverContext, type PopoverContextValue } from "../Popover/context";
import { PopoverTrigger } from "../Popover/Trigger";
import { PopoverFocusTargets } from "../Popover/types";
import { usePopover, type PopoverOptions } from "../Popover/usePopover";
import { DropdownContent } from "./Content";
import { DropdownContext, type DropdownContextValue } from "./context";
import { DropdownFieldTrigger } from "./FieldTrigger";
import { DropdownGroup } from "./Group";
import { DropdownItem } from "./Item";
import { DropdownSearch } from "./Search";
import {
  DropdownRoles,
  type DropdownMultipleSelection,
  type DropdownSingleSelection,
} from "./types";
import { useDropdownList } from "./useDropdownList";

type DropdownPopoverOptions = Pick<PopoverOptions, "placement">;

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
    focusOnOpen: PopoverFocusTargets.LIST,
  });
  const [searchPresent, setSearchPresent] = useState(false);
  const list = useDropdownList(popover.context, {
    role: DropdownRoles.LISTBOX,
    searchable: searchPresent,
  });
  const panelTakesMany = props.multiple === true && !searchPresent;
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
  const dropdownValue = useMemo<DropdownContextValue>(
    () => ({
      selection: props,
      activeIndex,
      elementsRef,
      labelsRef,
      getItemProps,
      markSelected,
      close,
      search: { present: searchPresent, setPresent: setSearchPresent },
    }),
    [
      props,
      activeIndex,
      elementsRef,
      labelsRef,
      getItemProps,
      markSelected,
      close,
      searchPresent,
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
  Search: DropdownSearch,
});
