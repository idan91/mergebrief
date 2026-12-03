import { FileStatuses } from "brief-core/chunk-layout";
import { DiffLineKinds } from "types/diff-lines";
import { describe, expect, it } from "vitest";

import { deriveChangedFiles, readLargestChange, sumChangedFiles } from ".";
import { makeFileDiff } from "./test-utils";

const NEW_FILE_DIFF = [
  "diff --git a/src/added.ts b/src/added.ts",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/src/added.ts",
  "@@ -0,0 +1,2 @@",
  "+first",
  "+second",
].join("\n");

const FILLED_EMPTY_FILE_DIFF = [
  "diff --git a/pkg/__init__.py b/pkg/__init__.py",
  "index e69de29bb2..7b4d68d70f 100644",
  "--- a/pkg/__init__.py",
  "+++ b/pkg/__init__.py",
  "@@ -0,0 +1 @@",
  "+VERSION = 1",
].join("\n");

const EMPTIED_FILE_DIFF = [
  "diff --git a/notes.txt b/notes.txt",
  "index 7b4d68d70f..e69de29bb2 100644",
  "--- a/notes.txt",
  "+++ b/notes.txt",
  "@@ -1 +0,0 @@",
  "-draft",
].join("\n");

const DELETED_FILE_DIFF = [
  "diff --git a/src/gone.ts b/src/gone.ts",
  "deleted file mode 100644",
  "--- a/src/gone.ts",
  "+++ /dev/null",
  "@@ -1,1 +0,0 @@",
  "-only",
].join("\n");

const RENAMED_FILE_DIFF = [
  "diff --git a/src/old-name.ts b/src/new-name.ts",
  "similarity index 90%",
  "rename from src/old-name.ts",
  "rename to src/new-name.ts",
  "--- a/src/old-name.ts",
  "+++ b/src/new-name.ts",
  "@@ -1,2 +1,2 @@",
  " kept",
  "-before",
  "+after",
].join("\n");

const NEW_BINARY_DIFF = [
  "diff --git a/art/logo.png b/art/logo.png",
  "new file mode 100644",
  "index 0000000..1b2c3d4",
  "Binary files /dev/null and b/art/logo.png differ",
].join("\n");

const DELETED_EMPTY_DIFF = [
  "diff --git a/src/.gitkeep b/src/.gitkeep",
  "deleted file mode 100644",
  "index e69de29..0000000",
].join("\n");

const MODE_ONLY_DIFF = [
  "diff --git a/bin/run.sh b/bin/run.sh",
  "old mode 100644",
  "new mode 100755",
].join("\n");

const HEADER_LOOKALIKE_DIFF = [
  "diff --git a/notes.md b/notes.md",
  "--- a/notes.md",
  "+++ b/notes.md",
  "@@ -1,2 +1,2 @@",
  " kept",
  "-deleted file mode 100644",
  "+new file mode 100644",
].join("\n");

describe("deriveChangedFiles", () => {
  it("counts each file's added and removed lines", () => {
    const diff = [
      makeFileDiff("src/app/main.ts", { added: 3, removed: 1 }),
      makeFileDiff("README.md", { removed: 2 }),
    ].join("\n");

    const files = deriveChangedFiles(diff);

    expect(
      files.map(({ path, added, removed }) => [path, added, removed]),
    ).toEqual([
      ["src/app/main.ts", 3, 1],
      ["README.md", 0, 2],
    ]);
  });

  it("splits each path into its folder and file name", () => {
    const diff = [
      makeFileDiff("src/app/main.ts"),
      makeFileDiff("README.md"),
    ].join("\n");

    const files = deriveChangedFiles(diff);

    expect(files.map(({ folder, name }) => [folder, name])).toEqual([
      ["src/app", "main.ts"],
      ["", "README.md"],
    ]);
  });

  it("marks a created file new and a removed file deleted", () => {
    const files = deriveChangedFiles(
      [NEW_FILE_DIFF, DELETED_FILE_DIFF, makeFileDiff("src/kept.ts")].join(
        "\n",
      ),
    );

    expect(files.map(({ path, status }) => [path, status])).toEqual([
      ["src/added.ts", FileStatuses.NEW],
      ["src/gone.ts", FileStatuses.DELETED],
      ["src/kept.ts", undefined],
    ]);
  });

  it("reads a hunkless file's status from its file header", () => {
    const files = deriveChangedFiles(
      [NEW_BINARY_DIFF, DELETED_EMPTY_DIFF, MODE_ONLY_DIFF].join("\n"),
    );

    expect(files.map(({ path, status }) => [path, status])).toEqual([
      ["art/logo.png", FileStatuses.NEW],
      ["src/.gitkeep", FileStatuses.DELETED],
      ["bin/run.sh", undefined],
    ]);
  });

  it("gives no status to a kept file that was empty or is emptied", () => {
    const files = deriveChangedFiles(
      [FILLED_EMPTY_FILE_DIFF, EMPTIED_FILE_DIFF].join("\n"),
    );

    expect(files.map(({ path, status }) => [path, status])).toEqual([
      ["pkg/__init__.py", undefined],
      ["notes.txt", undefined],
    ]);
  });

  it("reads no status from a changed line that quotes a file header", () => {
    const [file] = deriveChangedFiles(HEADER_LOOKALIKE_DIFF);

    expect(file?.status).toBeUndefined();
  });

  it("keeps the parsed rows of each file", () => {
    const [file] = deriveChangedFiles(NEW_FILE_DIFF);

    expect(file?.rows.map(({ kind, content }) => [kind, content])).toEqual([
      [DiffLineKinds.HUNK, "@@ -0,0 +1,2 @@"],
      [DiffLineKinds.ADD, "first"],
      [DiffLineKinds.ADD, "second"],
    ]);
  });

  it("lists a renamed file under its new path", () => {
    const [file] = deriveChangedFiles(RENAMED_FILE_DIFF);

    expect(file).toMatchObject({
      path: "src/new-name.ts",
      added: 1,
      removed: 1,
      status: undefined,
    });
  });

  it("derives no files from an empty diff", () => {
    expect(deriveChangedFiles("")).toEqual([]);
  });
});

const SIZED_FILES = deriveChangedFiles(
  [
    makeFileDiff("a.ts", { added: 3, removed: 1 }),
    makeFileDiff("b.ts", { added: 2, removed: 4 }),
  ].join("\n"),
);

describe("sumChangedFiles", () => {
  it("sums the file count and the added and removed lines", () => {
    expect(sumChangedFiles(SIZED_FILES)).toEqual({
      files: 2,
      added: 5,
      removed: 5,
    });
  });

  it("sums an empty list to zero", () => {
    expect(sumChangedFiles([])).toEqual({ files: 0, added: 0, removed: 0 });
  });
});

describe("readLargestChange", () => {
  it("reads the most lines one file adds and removes together", () => {
    expect(readLargestChange(SIZED_FILES)).toBe(6);
  });

  it("never reads below one so a ratio over it stays finite", () => {
    expect(readLargestChange([])).toBe(1);
  });
});
