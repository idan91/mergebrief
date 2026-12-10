import {
  useId,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";

import {
  useDropdownContext,
  type DropdownContextValue,
  type DropdownSearchPresence,
} from "../context";
import type { DropdownSelection } from "../types";
import { chooseValue, readChosenValues } from "../utils";
import { SEARCH_DEBOUNCE_MS } from "./consts";
import { useActiveRow } from "./hooks/useActiveRow";
import { useDebouncedText } from "./hooks/useDebouncedText";
import { useEndSeen } from "./hooks/useEndSeen";
import { useRowWindow } from "./hooks/useRowWindow";
import { useSearchPages, type SearchSource } from "./hooks/useSearchPages";
import { SearchRowKinds, SearchStatuses } from "./types";
import {
  describeSearchResults,
  findEdgeOptionIndex,
  findSteppedOptionIndex,
} from "./utils";

interface SearchRoot {
  readonly search: DropdownSearchPresence;
  readonly selection: DropdownSelection;
}

/** The parts of a Dropdown root the search part stands on; a Menu has neither. */
function requireSearchRoot({
  search,
  selection,
}: DropdownContextValue): SearchRoot {
  if (search === undefined || selection === undefined) {
    throw new Error("Dropdown.Search renders inside a Dropdown root");
  }
  return { search, selection };
}

/**
 * The search part's whole flow: the typed text and its pause, the pages it
 * asks for, the row the arrows are on, the window of mounted rows, and the
 * keys. It reports the part to its root, which hands it the keyboard, and
 * puts focus in the field as the panel opens.
 */
export function useSearchFacade<Row>(source: SearchSource<Row>) {
  const { t } = useTranslation();
  const dropdown = useDropdownContext();
  const { search, selection } = requireSearchRoot(dropdown);
  const { close } = dropdown;

  const { setPresent } = search;
  useLayoutEffect(() => {
    setPresent(true);
    return () => setPresent(false);
  }, [setPresent]);

  // The panel sits at the document's corner until it is placed: a focus
  // that scrolled to the field would drag the page there.
  const inputRef = useRef<HTMLInputElement | null>(null);
  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const baseId = useId();
  const typed = useDebouncedText(SEARCH_DEBOUNCE_MS);
  const pages = useSearchPages(source, typed.settledText);
  const { rows, shownText, status, canLoadMore, loadMore, reload } = pages;
  const active = useActiveRow(rows, shownText, readChosenValues(selection));
  const rowWindow = useRowWindow(rows, active.index, shownText);
  const { revealRow } = rowWindow;

  const listKey = `${shownText ?? ""}\n${pages.pageCount}`;
  const awaitsMore = status === SearchStatuses.MORE;
  const endRef = useEndSeen(listKey, awaitsMore, () => {
    if (canLoadMore) {
      void loadMore();
    }
  });

  function moveActiveTo(index: number | undefined): void {
    active.moveTo(index);
    revealRow(index);
  }

  function chooseRow(index: number | undefined): void {
    const row = index === undefined ? undefined : rows[index];
    if (row?.kind !== SearchRowKinds.OPTION) {
      return;
    }
    chooseValue(selection, row.value);
    if (!selection.multiple) {
      close();
    }
  }

  // Rows that still answer the text before are not what the reader asked for.
  const answersTypedText = !typed.settling && !pages.stale;
  const fieldIsEmpty = typed.text === "";

  function pressKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.nativeEvent.isComposing) {
      return;
    }
    const edgeKey = event.key === "Home" || event.key === "End";
    // Home and End are the caret's while there is text for it to cross.
    if (edgeKey && !fieldIsEmpty) {
      return;
    }

    switch (event.key) {
      case "ArrowDown": {
        moveActiveTo(findSteppedOptionIndex(rows, active.index, 1));
        break;
      }
      case "ArrowUp": {
        moveActiveTo(findSteppedOptionIndex(rows, active.index, -1));
        break;
      }
      case "Home": {
        moveActiveTo(findEdgeOptionIndex(rows, 1));
        break;
      }
      case "End": {
        moveActiveTo(findEdgeOptionIndex(rows, -1));
        break;
      }
      case "Enter": {
        if (answersTypedText) {
          chooseRow(active.index);
        }
        break;
      }
      default: {
        return;
      }
    }
    event.preventDefault();
  }

  function changeText(event: ChangeEvent<HTMLInputElement>): void {
    typed.change(event.target.value);
  }

  function clearText(): void {
    typed.change("");
    inputRef.current?.focus();
  }

  function retry(): void {
    inputRef.current?.focus();
    if (status === SearchStatuses.MORE_FAILED) {
      void loadMore();
    } else {
      void reload();
    }
  }

  const activeRowId =
    active.index === undefined ? undefined : `${baseId}-row-${active.index}`;

  return {
    inputRef,
    listId: `${baseId}-list`,
    activeRowId,
    getRowId: (index: number) => `${baseId}-row-${index}`,
    text: typed.text,
    changeText,
    clearText,
    pressKey,
    selection,
    status,
    busy: status === SearchStatuses.LOADING || pages.stale,
    /** How many options the list holds, once its last page is loaded. */
    optionTotal:
      status === SearchStatuses.COMPLETE ? pages.optionCount : undefined,
    message: describeSearchResults(t, {
      status,
      optionCount: pages.optionCount,
      text: shownText ?? "",
    }),
    activeIndex: active.index,
    pointAtRow: active.moveTo,
    chooseRow,
    retry,
    endRef,
    viewportRef: rowWindow.viewportRef,
    entries: rowWindow.entries,
    totalSize: rowWindow.totalSize,
    measureRow: rowWindow.measureRow,
  };
}
