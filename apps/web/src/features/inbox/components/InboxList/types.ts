import type { ValueOf } from "types";

import type { InboxItem } from "../../types";
import type { FoldSplit } from "../../utils";

/** Where an archive or a delete was asked from: a row's menu, or the selection bar. */
export const ArchiveScopes = {
  ROW: "row",
  SELECTION: "selection",
} as const;
export type ArchiveScope = ValueOf<typeof ArchiveScopes>;

/** The delete the modal is confirming, with where it was asked from. */
export interface PendingDelete {
  readonly items: readonly InboxItem[];
  readonly scope: ArchiveScope;
}

/** The keyboard cursor: its index in the rendered rows, -1 unplaced, and its key moves. */
export interface InboxCursor {
  readonly index: number;
  readonly moveCount: number;
  /** Puts the cursor on the row focus entered; not a key move, so nothing scrolls or refocuses. */
  readonly setCursorRow: (index: number) => void;
}

/** One read of the page, as its rows would render. */
export interface RowsRead {
  readonly sides: FoldSplit;
  /** Names the page the rows answer. */
  readonly pageKey: string;
  /** The rows came ahead of a live read. */
  readonly liveReadDue: boolean;
  /** Epoch ms the answer arrived; tells one read from the next. */
  readonly readAt: number;
}

/** The rows of a read that came ahead of its live read, and the read that followed it. */
export interface StoredRows extends Pick<
  RowsRead,
  "sides" | "pageKey" | "readAt"
> {
  readonly followedAt?: number;
}
