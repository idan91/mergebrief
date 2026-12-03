import { describe, expect, it } from "vitest";

import { deriveChangedFiles } from "../changed-files";
import { makeDiff, makeFileDiff } from "../changed-files/test-utils";
import { OPEN_BY_DEFAULT_ROW_BUDGET } from "./consts";
import {
  formatFolderLabel,
  readOpen,
  setEveryOpen,
  summarizeChangedFiles,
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

describe("formatFolderLabel", () => {
  it("shows the folders below the shared one with a trailing slash", () => {
    expect(formatFolderLabel("apps/web/src/hooks", "apps/web")).toBe(
      "src/hooks/",
    );
  });

  it("shows nothing for a file directly in the shared folder", () => {
    expect(formatFolderLabel("apps/web", "apps/web")).toBe("");
  });

  it("shows the whole folder when the files share none", () => {
    expect(formatFolderLabel("docs", "")).toBe("docs/");
  });

  it("shows nothing for a file at the repo root", () => {
    expect(formatFolderLabel("", "")).toBe("");
  });
});
