// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appI18n } from "../../../../i18n/I18nProvider";
import { parseInboxResponse } from "../../schemas";
import type { InboxItem } from "../../types";
import type { FoldSplit } from "../../utils";
import { ArchiveScopes, type RowsRead, type StoredRows } from "./types";
import { ROW_LINK_ATTRIBUTE } from "./consts";
import {
  describeArchiveOutcome,
  focusCursorRow,
  hasDroppedRow,
  keepStoredRows,
  listMatchingRows,
  NO_ROW,
  placeInStoredOrder,
  readRowIndex,
  readSelectionText,
} from "./utils";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
});

function readRequestUrl(input: string | URL | Request): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

function makeWireItem(prNumber: number) {
  return {
    repoId: "424242",
    repoSlug: "o/r",
    prNumber,
    title: `PR ${String(prNumber)}`,
    state: "open",
    draft: false,
    source: "installation",
    installationId: "10",
    viewerIsAuthor: false,
    viewerCanDelete: false,
    viewerCanPush: false,
    reviewState: "new",
    behind: false,
    unreachable: false,
    generation: null,
    latestBriefAt: null,
    githubUpdatedAt: null,
    stack: null,
  };
}

function makeWirePage(page: number, numbers: readonly number[], total: number) {
  return {
    items: numbers.map(makeWireItem),
    page,
    pageSize: 2,
    total,
    archivedTotal: 0,
    counts: { new: total, inProgress: 0, reviewed: 0, updated: 0 },
    viewer: { login: "octocat", avatarUrl: "https://a/1" },
    reachableInstallations: [],
    repositories: [{ repoId: "424242", repoSlug: "o/r" }],
    installUrl: null,
  };
}

function answerPages(pages: Record<string, unknown>): void {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(readRequestUrl(input), "http://x");
    const page = url.searchParams.get("page") ?? "1";
    const body = pages[page];
    return new Response(JSON.stringify(body ?? { error: "x" }), {
      status: body === undefined ? 500 : 200,
      headers: { "content-type": "application/json" },
    });
  });
}

function makeClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe("listMatchingRows", () => {
  it("reads every page up to the cap, in order, each row once", async () => {
    answerPages({
      "1": makeWirePage(1, [1, 2], 5),
      "2": makeWirePage(2, [2, 3], 5),
      "3": makeWirePage(3, [4, 5], 5),
    });

    const rows = await listMatchingRows(makeClient(), {
      params: {},
      total: 5,
      pageSize: 2,
      cap: 200,
    });

    expect(rows.map((row) => row.prNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("stops at the cap and never reads the pages past it", async () => {
    answerPages({
      "1": makeWirePage(1, [1, 2], 5),
      "2": makeWirePage(2, [3, 4], 5),
    });

    const rows = await listMatchingRows(makeClient(), {
      params: {},
      total: 5,
      pageSize: 2,
      cap: 3,
    });

    expect(rows.map((row) => row.prNumber)).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a page that fails ends the read with the rows so far", async () => {
    answerPages({ "1": makeWirePage(1, [1, 2], 4) });

    const rows = await listMatchingRows(makeClient(), {
      params: {},
      total: 4,
      pageSize: 2,
      cap: 200,
    });

    expect(rows.map((row) => row.prNumber)).toEqual([1, 2]);
  });

  it("a page that will not parse ends the read too", async () => {
    answerPages({ "1": makeWirePage(1, [1, 2], 4), "2": { items: "no" } });

    const rows = await listMatchingRows(makeClient(), {
      params: {},
      total: 4,
      pageSize: 2,
      cap: 200,
    });

    expect(rows.map((row) => row.prNumber)).toEqual([1, 2]);
  });
});

describe("readSelectionText", () => {
  const t = appI18n.t;

  it("reads nothing, the count, the whole match, or the capped match", () => {
    const base = { selectedCount: 0, allMatching: false, total: 37, cap: 200 };
    expect(readSelectionText(t, base)).toBe("Nothing selected");
    expect(readSelectionText(t, { ...base, selectedCount: 1 })).toBe(
      "1 selected",
    );
    expect(readSelectionText(t, { ...base, allMatching: true })).toBe(
      "All 37 matching selected",
    );
    expect(
      readSelectionText(t, { ...base, allMatching: true, total: 201 }),
    ).toBe("The first 200 of 201 matching selected");
  });
});

describe("describeArchiveOutcome", () => {
  const t = appI18n.t;
  const row = { scope: ArchiveScopes.ROW, total: 1, indeterminate: false };
  const selection = {
    scope: ArchiveScopes.SELECTION,
    total: 3,
    indeterminate: false,
  };

  it("a row reads its own line for either direction and outcome", () => {
    const archived = { ...row, restoring: false };
    const restored = { ...row, restoring: true };
    expect(describeArchiveOutcome(t, { ...archived, done: 1 })).toBe(
      "Archived; it comes back when a new brief lands",
    );
    expect(describeArchiveOutcome(t, { ...archived, done: 0 })).toBe(
      "Archive failed; the row is still here",
    );
    expect(describeArchiveOutcome(t, { ...restored, done: 1 })).toBe(
      "Back in your Inbox",
    );
    expect(describeArchiveOutcome(t, { ...restored, done: 0 })).toBe(
      "Unarchive failed; the row is still archived",
    );
  });

  it("a selection reads the count, or the tally when any failed", () => {
    const archived = { ...selection, restoring: false };
    const restored = { ...selection, restoring: true };
    expect(describeArchiveOutcome(t, { ...archived, done: 3 })).toBe(
      "Archived 3",
    );
    expect(describeArchiveOutcome(t, { ...archived, done: 1 })).toBe(
      "Archived 1 of 3; 2 failed",
    );
    expect(describeArchiveOutcome(t, { ...restored, done: 3 })).toBe(
      "Unarchived 3",
    );
    expect(describeArchiveOutcome(t, { ...restored, done: 0 })).toBe(
      "Unarchived 0 of 3; 3 failed",
    );
  });
});

/** A row holding a repository link before its link to the brief. */
function makeRow(): { row: HTMLLIElement; link: HTMLAnchorElement } {
  const row = document.createElement("li");
  const repoLink = document.createElement("a");
  const link = document.createElement("a");
  link.setAttribute(ROW_LINK_ATTRIBUTE, "");
  row.append(repoLink, link);
  return { row, link };
}

describe("focusCursorRow", () => {
  it("focuses the brief link without a scroll, then brings the row in", () => {
    const { row, link } = makeRow();
    document.body.append(row);
    const steps: string[] = [];
    const focus = vi.spyOn(link, "focus").mockImplementation(() => {
      steps.push("focus");
    });
    const scrollIntoView = vi.fn(() => {
      steps.push("scroll");
    });
    row.scrollIntoView = scrollIntoView;

    focusCursorRow(row);
    row.remove();

    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({
      block: "nearest",
      behavior: "instant",
    });
    expect(steps).toEqual(["focus", "scroll"]);
  });
});

describe("readRowIndex", () => {
  it("counts the row holding the target through both lists", () => {
    const lists = document.createElement("div");
    const [aboveList, belowList] = [
      document.createElement("ol"),
      document.createElement("ol"),
    ];
    const rows = [makeRow(), makeRow(), makeRow()];
    aboveList.append(rows[0]!.row);
    belowList.append(rows[1]!.row, rows[2]!.row);
    lists.append(aboveList, belowList);

    expect(readRowIndex(lists, rows[2]!.link)).toBe(2);
    expect(readRowIndex(lists, lists)).toBe(NO_ROW);
    expect(readRowIndex(null, rows[0]!.link)).toBe(NO_ROW);
  });
});

function makeItems(
  numbers: readonly number[],
  title: string,
): readonly InboxItem[] {
  const items = numbers.map((prNumber) => ({
    ...makeWireItem(prNumber),
    title,
  }));
  const wirePage = makeWirePage(1, [], items.length);
  const parsed = parseInboxResponse({ ...wirePage, items });
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value.items;
}

/** Rows `above` need the reviewer; the title tells one read's facts from another's. */
function makeSides(
  above: readonly number[],
  below: readonly number[] = [],
  title = "stored",
): FoldSplit {
  return { above: makeItems(above, title), below: makeItems(below, title) };
}

describe("keepStoredRows", () => {
  const stored: StoredRows = {
    sides: makeSides([1, 2]),
    pageKey: "page-1",
    readAt: 100,
  };
  const liveRead: RowsRead = {
    sides: makeSides([2, 1], [], "live"),
    pageKey: "page-1",
    liveReadDue: false,
    readAt: 200,
  };
  const followed = { ...stored, followedAt: 200 };

  it("starts from a read ahead of its live read, and keeps that one", () => {
    const early = { ...stored, liveReadDue: true };
    const kept = keepStoredRows(undefined, early, false);

    expect(kept).toEqual(stored);
    expect(keepStoredRows(kept, early, false)).toBe(kept);
  });

  it("starts over from a newer read, or another page's, that came ahead", () => {
    const newer = { ...stored, liveReadDue: true, readAt: 300 };
    const otherPage = { ...stored, liveReadDue: true, pageKey: "page-2" };

    expect(keepStoredRows(followed, newer, true)).toEqual({
      ...stored,
      readAt: 300,
    });
    expect(keepStoredRows(followed, otherPage, true)).toEqual({
      ...stored,
      pageKey: "page-2",
    });
  });

  it("holds through the one read that follows, while the reviewer is inside", () => {
    const held = keepStoredRows(stored, liveRead, true);

    expect(held).toEqual(followed);
    expect(keepStoredRows(held, liveRead, true)).toBe(held);
    expect(
      keepStoredRows(held, { ...liveRead, readAt: 300 }, true),
    ).toBeUndefined();
    expect(keepStoredRows(stored, liveRead, false)).toBeUndefined();
  });

  it("carries no held row to another page, though the reviewer is inside", () => {
    const otherPage = { ...liveRead, pageKey: "page-2" };

    expect(keepStoredRows(stored, otherPage, true)).toBeUndefined();
    expect(keepStoredRows(followed, otherPage, true)).toBeUndefined();
  });

  it("holds nothing over an empty read, or with nothing stored", () => {
    const empty = { ...liveRead, sides: makeSides([]) };

    expect(keepStoredRows(stored, empty, true)).toBeUndefined();
    expect(keepStoredRows(undefined, liveRead, true)).toBeUndefined();
  });
});

describe("placeInStoredOrder", () => {
  it("puts the read's facts where each stored row was, across the fold", () => {
    const placed = placeInStoredOrder(makeSides([1, 2], [3]), {
      sides: makeSides([3], [2, 1], "live"),
    });

    expect(placed).toEqual(makeSides([1, 2], [3], "live"));
  });

  it("keeps a row the read dropped as it was, and adds no new one", () => {
    const placed = placeInStoredOrder(makeSides([1, 2]), {
      sides: makeSides([4, 2], [], "live"),
    });

    expect(placed).toEqual({
      above: [...makeSides([1]).above, ...makeSides([2], [], "live").above],
      below: [],
    });
  });
});

describe("hasDroppedRow", () => {
  it("finds a row the read lacks on either side, not a moved or new one", () => {
    const stored = makeSides([1], [2]);

    expect(hasDroppedRow(stored, { sides: makeSides([2, 3], [1]) })).toBe(
      false,
    );
    expect(hasDroppedRow(stored, { sides: makeSides([1]) })).toBe(true);
    expect(hasDroppedRow(stored, { sides: makeSides([], [2]) })).toBe(true);
  });
});
