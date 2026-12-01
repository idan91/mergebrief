import { useState } from "react";

import type { DiffLine } from "@web/utils/diffTokens/types";

export interface ReasonRowState {
  openReasonRowId: string | null;
  toggleReasonRow: (rowId: string, opener: HTMLElement) => void;
  closeReasonRow: () => void;
}

/** The open reason row, tagged with the row set its id indexes. */
interface OpenReasonRow {
  rowId: string;
  opener: HTMLElement;
  rows: readonly DiffLine[];
}

/**
 * The one reason row a table has open, keyed by the row view id, and the
 * row that opened it so Close, Escape and a second toggle hand focus back.
 * The id names an index, so a new row set closes it: the row at that index
 * may be another row now.
 */
export function useReasonRow(rows: readonly DiffLine[]): ReasonRowState {
  const [held, setHeld] = useState<OpenReasonRow | undefined>(undefined);
  const open = held?.rows === rows ? held : undefined;
  // Dropped, not just unread: the same rows coming back must not reopen it.
  if (held !== undefined && open === undefined) {
    setHeld(undefined);
  }

  const toggleReasonRow = (rowId: string, opener: HTMLElement) => {
    if (open?.rowId === rowId) {
      opener.focus();
      setHeld(undefined);
      return;
    }
    setHeld({ rowId, opener, rows });
  };
  const closeReasonRow = () => {
    open?.opener.focus();
    setHeld(undefined);
  };

  return {
    openReasonRowId: open?.rowId ?? null,
    toggleReasonRow,
    closeReasonRow,
  };
}
