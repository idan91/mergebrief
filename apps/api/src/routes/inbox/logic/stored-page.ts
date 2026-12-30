// The Inbox page as stored, for a reader who asks again when a live read is
// due: the rows arrive without waiting for GitHub.
import type { InboxResponse } from "contract";
import type { InboxRow, PullRequestRow } from "persistence";
import { hasInboxRowsDue, isCoolingDown, listsDueRow } from "../../live-read";
import type { InboxReadSources } from "../../live-read/types";
import type { InboxPageInput, ListInboxDeps } from "../types";
import { readInboxPage } from "./inbox-page";
import {
  readKnownStacks,
  type LiveStacks,
  type LiveStacksInput,
} from "./live-stacks";

export interface StoredPageInput extends Pick<
  LiveStacksInput,
  "sessionTokenHash" | "repoNames"
> {
  readonly pageInput: InboxPageInput;
  /** What the live read this page stands in for would cover. */
  readonly sources: InboxReadSources;
  /** Starts that live read, the listed rows first; the page never waits for it. */
  readonly startRowsRead: (listedRows: readonly PullRequestRow[]) => void;
}

/**
 * The stored page, marked when a live read would ask GitHub for a row or an
 * open list, and the rows' read started, so the next answer finds it under
 * way. Marked as missed while the reader's last read holds the next one
 * back. Absent when it holds no row while one is due: an empty state
 * the next answer may contradict is no page to show first.
 */
export async function readStoredPage(
  deps: Pick<ListInboxDeps, "handle" | "openPullsCache">,
  input: StoredPageInput,
): Promise<InboxResponse | undefined> {
  const { handle, openPullsCache } = deps;
  const { pageInput, sources, sessionTokenHash, repoNames } = input;
  const readerId = sources.ownerUserId;
  let listsDue = false;
  let rowUnchecked = false;
  let listedRows: readonly PullRequestRow[] = [];
  async function placeKnownStacks(
    rows: readonly InboxRow[],
  ): Promise<LiveStacks> {
    const known = readKnownStacks(
      { openPullsCache },
      { sessionTokenHash, rows, repoNames },
    );
    listsDue = known.listsDue;
    rowUnchecked = listsDueRow(rows, new Date());
    listedRows = rows.map(({ pullRequest }) => pullRequest);
    return known.stacks;
  }

  const [page, rowsDue] = await Promise.all([
    readInboxPage({ handle, readLiveStacks: placeKnownStacks }, pageInput),
    hasInboxRowsDue({ handle, readerId }, sources),
  ]);

  if (rowsDue && page.items.length === 0) {
    return undefined;
  }
  if (rowsDue) {
    input.startRowsRead(listedRows);
  }
  if (rowsDue || listsDue) {
    return { ...page, liveReadDue: true };
  }
  if (rowUnchecked && isCoolingDown({ readerId }, new Date())) {
    return { ...page, liveReadMissed: true };
  }
  return page;
}
