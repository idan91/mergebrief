// @vitest-environment jsdom
import type { TFunction } from "i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DiffViews } from "@web/components/DiffRows/types";
import { deriveChangedFiles } from "../changed-files";
import { makeDiff, makeFileDiff } from "../changed-files/test-utils";
import { OPEN_BY_DEFAULT_ROW_BUDGET } from "./consts";
import { FilesReadStates, type FilesReadFacts } from "./types";
import {
  findFirstBelow,
  focusFirstShown,
  formatFilesTally,
  holdsFileRail,
  isKeptDiffExpired,
  isPageAtEnd,
  readBarBottom,
  readOpen,
  resolveDrawnView,
  selectFilesReadState,
  setEveryOpen,
  stepFile,
  summarizeChangedFiles,
  toFileRowId,
  toggleMember,
} from "./utils";

/** A hunk header and one context row ride every fixture file beside its added rows. */
const FIXTURE_ROWS_PER_FILE = 2;

function makeFilesOfRows(rowCount: number) {
  const added = rowCount - FIXTURE_ROWS_PER_FILE;
  return deriveChangedFiles(makeFileDiff("src/big.ts", { added }));
}

describe("summarizeChangedFiles", () => {
  it("opens every file when the diff sits exactly on the row budget", () => {
    const files = makeFilesOfRows(OPEN_BY_DEFAULT_ROW_BUDGET);

    expect(summarizeChangedFiles(files).opensByDefault).toBe(true);
  });

  it("starts collapsed one row past the budget", () => {
    const files = makeFilesOfRows(OPEN_BY_DEFAULT_ROW_BUDGET + 1);

    expect(summarizeChangedFiles(files).opensByDefault).toBe(false);
  });

  it("counts the budget across every file, not per file", () => {
    const half = Math.ceil(OPEN_BY_DEFAULT_ROW_BUDGET / 2);
    const diff = [
      makeFileDiff("src/a.ts", { added: half }),
      makeFileDiff("src/b.ts", { added: half }),
    ].join("\n");

    const summary = summarizeChangedFiles(deriveChangedFiles(diff));

    expect(summary.opensByDefault).toBe(false);
  });

  it("totals the files and names the folder they share", () => {
    const diff = [
      makeFileDiff("apps/web/src/a.ts", { added: 3, removed: 1 }),
      makeFileDiff("apps/web/docs/b.md", { added: 2 }),
    ].join("\n");

    const summary = summarizeChangedFiles(deriveChangedFiles(diff));

    expect(summary.totals).toEqual({ files: 2, added: 5, removed: 1 });
    expect(summary.root).toBe("apps/web");
    expect(summary.largestChange).toBe(4);
  });

  it("sizes one token plan entry per file by its rows", () => {
    const files = deriveChangedFiles(
      makeFileDiff("src/a.ts", { added: 3, removed: 1 }),
    );

    expect(summarizeChangedFiles(files).chunkSizes).toEqual([
      { file: "src/a.ts", rowCount: 6 },
    ]);
  });
});

describe("readOpen", () => {
  it("falls back to the default for a file nobody toggled", () => {
    expect(readOpen({}, "src/a.ts", true)).toBe(true);
    expect(readOpen({}, "src/a.ts", false)).toBe(false);
  });

  it("lets the reader's toggle beat the default", () => {
    expect(readOpen({ "src/a.ts": false }, "src/a.ts", true)).toBe(false);
    expect(readOpen({ "src/a.ts": true }, "src/a.ts", false)).toBe(true);
  });

  it("reads a path named like an object member as untoggled", () => {
    expect(readOpen({}, "constructor", false)).toBe(false);
  });
});

describe("setEveryOpen", () => {
  it("records one answer for every listed file", () => {
    const files = deriveChangedFiles(makeDiff(["src/a.ts", "src/b.ts"]));

    expect(setEveryOpen(files, false)).toEqual({
      "src/a.ts": false,
      "src/b.ts": false,
    });
  });
});

const READ_WITH_FILES: FilesReadFacts = {
  hasSpan: true,
  isPending: false,
  canRetry: false,
  isError: false,
  fileCount: 2,
};

describe("selectFilesReadState", () => {
  it("is ready once a read holds a file", () => {
    expect(selectFilesReadState(READ_WITH_FILES)).toBe(FilesReadStates.READY);
  });

  it("reads nothing while no span is known", () => {
    const facts = { ...READ_WITH_FILES, hasSpan: false, isPending: true };

    expect(selectFilesReadState(facts)).toBe(FilesReadStates.IDLE);
  });

  it("is pending until the read answers", () => {
    const facts = { ...READ_WITH_FILES, isPending: true, fileCount: 0 };

    expect(selectFilesReadState(facts)).toBe(FilesReadStates.PENDING);
  });

  it("offers the retry of a timed-out read before calling it failed", () => {
    const facts = { ...READ_WITH_FILES, canRetry: true, isError: true };

    expect(selectFilesReadState(facts)).toBe(FilesReadStates.TIMED_OUT);
  });

  it("is unavailable on a failed read and on a diff with no file", () => {
    const failed = { ...READ_WITH_FILES, isError: true };
    const empty = { ...READ_WITH_FILES, fileCount: 0 };

    expect(selectFilesReadState(failed)).toBe(FilesReadStates.UNAVAILABLE);
    expect(selectFilesReadState(empty)).toBe(FilesReadStates.UNAVAILABLE);
  });
});

describe("holdsFileRail", () => {
  it("keeps the column while files are on their way and once they land", () => {
    expect(holdsFileRail(FilesReadStates.PENDING)).toBe(true);
    expect(holdsFileRail(FilesReadStates.READY)).toBe(true);
  });

  it("gives the column back when no file will show", () => {
    expect(holdsFileRail(FilesReadStates.IDLE)).toBe(false);
    expect(holdsFileRail(FilesReadStates.TIMED_OUT)).toBe(false);
    expect(holdsFileRail(FilesReadStates.UNAVAILABLE)).toBe(false);
  });
});

describe("toFileRowId", () => {
  it("gives a path with a space an id with none", () => {
    expect(toFileRowId("docs/read me.md")).toBe(
      "wait-file-docs%2Fread%20me.md",
    );
  });

  it("keeps two paths that differ only by a separator apart", () => {
    expect(toFileRowId("a/b.ts")).not.toBe(toFileRowId("a-b.ts"));
  });
});

describe("stepFile", () => {
  const files = deriveChangedFiles(makeDiff(["a.ts", "b.ts", "c.ts"]));

  it("steps forward and back from the current file", () => {
    expect(stepFile(files, "b.ts", 1)).toBe("c.ts");
    expect(stepFile(files, "b.ts", -1)).toBe("a.ts");
  });

  it("names no file past either end", () => {
    expect(stepFile(files, "c.ts", 1)).toBeUndefined();
    expect(stepFile(files, "a.ts", -1)).toBeUndefined();
  });

  it("starts at the first file when the current one is not shown", () => {
    expect(stepFile(files, "gone.ts", 1)).toBe("a.ts");
    expect(stepFile(files, undefined, -1)).toBe("a.ts");
  });

  it("names no file in an empty list", () => {
    expect(stepFile([], undefined, 1)).toBeUndefined();
  });
});

describe("readBarBottom", () => {
  it("reads the top of the viewport when no bar is drawn", () => {
    expect(readBarBottom(null)).toBe(0);
  });

  it("reads where the bar ends", () => {
    const bar = document.createElement("div");
    bar.getBoundingClientRect = () => new DOMRect(0, 0, 100, 52);

    expect(readBarBottom(bar)).toBe(52);
  });
});

describe("isPageAtEnd", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.scrollY = 0;
  });

  function stubPageHeight(height: number): void {
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(
      height,
    );
  }

  it("is at the end once the viewport reaches the page's last pixel", () => {
    stubPageHeight(window.innerHeight + 500);
    window.scrollY = 499.4;

    expect(isPageAtEnd()).toBe(true);
  });

  it("is not at the end with page left to scroll", () => {
    stubPageHeight(window.innerHeight + 500);
    window.scrollY = 400;

    expect(isPageAtEnd()).toBe(false);
  });
});

describe("focusFirstShown", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  function makeField(value: string): HTMLInputElement {
    const field = document.createElement("input");
    field.value = value;
    document.body.append(field);
    return field;
  }

  it("skips a field that refuses focus, as a hidden one does", () => {
    const hidden = makeField("src");
    hidden.focus = () => undefined;
    const shown = makeField("src");

    focusFirstShown([hidden, shown]);

    expect(document.activeElement).toBe(shown);
    expect(shown.selectionEnd).toBe(3);
  });

  it("passes over a field marked unavailable", () => {
    const unavailable = makeField("src");
    unavailable.setAttribute("aria-disabled", "true");

    const focused = focusFirstShown([unavailable]);

    expect(focused).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("stops at the first field that takes focus", () => {
    const first = makeField("");
    const second = makeField("");

    const focused = focusFirstShown([null, first, second]);

    expect(focused).toBe(true);
    expect(document.activeElement).toBe(first);
  });

  it("says no field took focus when the page draws none", () => {
    expect(focusFirstShown([null, null])).toBe(false);
  });
});

describe("formatFilesTally", () => {
  const t = ((key: string, values: Record<string, number>) =>
    `${key} ${JSON.stringify(values)}`) as TFunction;

  it("counts every file while nothing is filtered", () => {
    const tally = { shown: 4, total: 4, isFiltering: false };

    expect(formatFilesTally(t, tally)).toBe(
      'pulls.wait.files.count {"count":4}',
    );
  });

  it("counts the files left of the files changed under a filter", () => {
    const tally = { shown: 4, total: 4, isFiltering: true };

    expect(formatFilesTally(t, tally)).toBe(
      'pulls.wait.files.countOf {"shown":4,"count":4}',
    );
  });
});

describe("resolveDrawnView", () => {
  it("draws the chosen split view where two sides have room", () => {
    expect(resolveDrawnView(DiffViews.SPLIT, true)).toBe(DiffViews.SPLIT);
  });

  it("draws unified where a chosen split view has no room", () => {
    expect(resolveDrawnView(DiffViews.SPLIT, false)).toBe(DiffViews.UNIFIED);
  });

  it("draws unified when unified is chosen, whatever the room", () => {
    expect(resolveDrawnView(DiffViews.UNIFIED, true)).toBe(DiffViews.UNIFIED);
  });
});

describe("toggleMember", () => {
  it("adds a member the set lacks", () => {
    expect([...toggleMember(new Set(["app"]), "lib")]).toEqual(["app", "lib"]);
  });

  it("drops a member the set holds", () => {
    expect([...toggleMember(new Set(["app", "lib"]), "app")]).toEqual(["lib"]);
  });

  it("leaves the set it was given as it was", () => {
    const members: ReadonlySet<string> = new Set(["app"]);

    toggleMember(members, "app");

    expect([...members]).toEqual(["app"]);
  });
});

describe("isKeptDiffExpired", () => {
  it("keeps the last diff while the span's first read is in flight", () => {
    const read = { isPlaceholderData: true, errorUpdateCount: 0 };

    expect(isKeptDiffExpired(read)).toBe(false);
  });

  it("drops the last diff once a read of the span has failed", () => {
    const read = { isPlaceholderData: true, errorUpdateCount: 1 };

    expect(isKeptDiffExpired(read)).toBe(true);
  });

  it("leaves the span's own diff alone after an earlier failure", () => {
    const read = { isPlaceholderData: false, errorUpdateCount: 1 };

    expect(isKeptDiffExpired(read)).toBe(false);
  });
});

/** Boxes one under another, each ending at the given bottom edge. */
function makeBoxesEndingAt(bottoms: readonly number[]): HTMLElement[] {
  return bottoms.map((bottom) => {
    const box = document.createElement("div");
    vi.spyOn(box, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, bottom - 10, 0, 10),
    );
    return box;
  });
}

describe("findFirstBelow", () => {
  it("finds the first box that ends below the edge", () => {
    const boxes = makeBoxesEndingAt([10, 20, 30, 40, 50]);

    expect(findFirstBelow(boxes, 25)).toBe(boxes[2]);
  });

  it("skips a box that ends on the edge itself", () => {
    const boxes = makeBoxesEndingAt([10, 20, 30]);

    expect(findFirstBelow(boxes, 20)).toBe(boxes[2]);
  });

  it("finds nothing when every box ends above the edge", () => {
    expect(findFirstBelow(makeBoxesEndingAt([10, 20]), 99)).toBeUndefined();
  });

  it("finds nothing among no boxes", () => {
    expect(findFirstBelow([], 0)).toBeUndefined();
  });
});
