import { useQueryClient } from "@tanstack/react-query";
import { useCallback, type RefObject } from "react";
import type { InboxArchivedFilter } from "types/inbox";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import {
  dropInboxRows,
  dropInboxRowsFromLateReads,
  restoreInboxRows,
  type InboxListSnapshot,
} from "../../queries";
import type { InboxItem } from "../../types";
import { useAfterPress } from "./useAfterPress";

export interface GoneRowsInput extends InboxListSnapshot {
  readonly archived: InboxArchivedFilter;
}

export interface GoneRows {
  /** The list on screen, for an Undo to put rows back into. */
  readonly shownList: RefObject<InboxListSnapshot>;
  readonly recordPress: () => void;
  /** Takes rows the server let go out of the list, ahead of the re-read. */
  readonly dropRows: (gone: readonly InboxItem[]) => void;
  /** Puts rows an Undo brought back into the list they left, ahead of the re-read. */
  readonly restoreRows: (
    restored: readonly InboxItem[],
    before: InboxListSnapshot,
  ) => void;
}

/** Moves the rows a finished write moved, without waiting for the Inbox to be read again. */
export function useGoneRows({
  params,
  items,
  archived,
}: GoneRowsInput): GoneRows {
  const queryClient = useQueryClient();
  const shownList = useCommittedRef<InboxListSnapshot>({ params, items });
  const { recordPress, runAfterPress } = useAfterPress();

  const dropRows = useCallback(
    (gone: readonly InboxItem[]): void => {
      dropInboxRowsFromLateReads(queryClient, gone, archived);
      runAfterPress(() => dropInboxRows(queryClient, gone, archived));
    },
    [archived, queryClient, runAfterPress],
  );
  const restoreRows = useCallback(
    (restored: readonly InboxItem[], before: InboxListSnapshot): void => {
      runAfterPress(() => restoreInboxRows(queryClient, restored, before));
    },
    [queryClient, runAfterPress],
  );

  return { shownList, recordPress, dropRows, restoreRows };
}
