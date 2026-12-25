// The Inbox page as stored, for a reader who asks again when a live read is
// due: no GitHub call, so the rows arrive without waiting for one.
import type { InboxResponse } from "contract";
import type { InboxRow } from "persistence";
import { hasInboxRowsDue } from "../../live-read";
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
}

/**
 * The stored page, marked when a live read would ask GitHub for a row or an
 * open list. Absent when it holds no row while one is due: an empty state
 * the next answer may contradict is no page to show first.
 */
export async function readStoredPage(
  deps: Pick<ListInboxDeps, "handle" | "openPullsCache">,
  input: StoredPageInput,
): Promise<InboxResponse | undefined> {
  const { handle, openPullsCache } = deps;
  const { pageInput, sources, sessionTokenHash, repoNames } = input;
  let listsDue = false;
  async function placeKnownStacks(
    rows: readonly InboxRow[],
  ): Promise<LiveStacks> {
    const known = readKnownStacks(
      { openPullsCache },
      { sessionTokenHash, rows, repoNames },
    );
    listsDue = known.listsDue;
    return known.stacks;
  }

  const [page, rowsDue] = await Promise.all([
    readInboxPage({ handle, readLiveStacks: placeKnownStacks }, pageInput),
    hasInboxRowsDue({ handle, readerId: sources.ownerUserId }, sources),
  ]);

  if (rowsDue && page.items.length === 0) {
    return undefined;
  }
  if (rowsDue || listsDue) {
    return { ...page, liveReadDue: true };
  }
  return page;
}
