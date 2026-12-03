import { describe, expect, it } from "vitest";

import { deriveChangedFiles } from ".";
import { makeDiff } from "./test-utils";
import {
  buildFileTree,
  filterFileTree,
  flattenFileTree,
  readSharedRoot,
} from "./tree";
import {
  FileTreeNodeKinds,
  type ChangedFile,
  type FileTreeNode,
} from "./types";

interface FolderOutline {
  readonly folder: string;
  readonly path: string;
  readonly fileCount: number;
  readonly children: readonly TreeOutline[];
}

/** A folder as its label, path, count and children; a file as its row text, prefix then name. */
type TreeOutline = FolderOutline | string;

function shapeOutline(nodes: readonly FileTreeNode[]): TreeOutline[] {
  return nodes.map((node) => {
    if (node.kind === FileTreeNodeKinds.FILE) {
      return `${node.prefix}${node.file.name}`;
    }
    return {
      folder: node.label,
      path: node.path,
      fileCount: node.fileCount,
      children: shapeOutline(node.children),
    };
  });
}

function deriveFiles(paths: readonly string[]): ChangedFile[] {
  return deriveChangedFiles(makeDiff(paths));
}

function readOutlineOf(paths: readonly string[]): TreeOutline[] {
  const files = deriveFiles(paths);
  const root = readSharedRoot(files);
  return shapeOutline(buildFileTree(files, root));
}

function readRootOf(paths: readonly string[]): string {
  return readSharedRoot(deriveFiles(paths));
}

describe("readSharedRoot", () => {
  it("reads a lone file's folder as the root", () => {
    expect(readRootOf(["apps/web/src/main.ts"])).toBe("apps/web/src");
  });

  it("reads the deepest folder every file sits under", () => {
    const paths = ["apps/web/src/a/one.ts", "apps/web/src/b/two.ts"];

    expect(readRootOf(paths)).toBe("apps/web/src");
  });

  it("matches whole folder names, never a shared name prefix", () => {
    expect(readRootOf(["src/app/one.ts", "src/apple/two.ts"])).toBe("src");
  });

  it("reads no root for files in different top folders", () => {
    expect(readRootOf(["apps/one.ts", "packages/two.ts"])).toBe("");
  });

  it("reads no root when a file sits at the repo root", () => {
    expect(readRootOf(["src/one.ts", "README.md"])).toBe("");
  });

  it("reads no root for no files", () => {
    expect(readSharedRoot([])).toBe("");
  });
});

describe("buildFileTree", () => {
  it("lists folders by name first, then files by name", () => {
    const paths = ["src/zeta.ts", "src/beta/b2.ts", "src/alpha.ts"];
    const withSibling = [...paths, "src/beta/b1.ts", "src/gamma/g1.ts"];

    expect(readOutlineOf([...withSibling, "src/gamma/g2.ts"])).toEqual([
      {
        folder: "beta",
        path: "beta",
        fileCount: 2,
        children: ["b1.ts", "b2.ts"],
      },
      {
        folder: "gamma",
        path: "gamma",
        fileCount: 2,
        children: ["g1.ts", "g2.ts"],
      },
      "alpha.ts",
      "zeta.ts",
    ]);
  });

  it("folds a chain of single-child folders into one row", () => {
    const paths = [
      "src/ui/components/BriefView/one.ts",
      "src/ui/components/BriefView/two.ts",
      "src/main.ts",
    ];

    expect(readOutlineOf(paths)).toEqual([
      {
        folder: "ui/components/BriefView",
        path: "ui/components/BriefView",
        fileCount: 2,
        children: ["one.ts", "two.ts"],
      },
      "main.ts",
    ]);
  });

  it("lists a folded chain's own files after its subfolders", () => {
    const paths = [
      "src/a/b/one.ts",
      "src/a/b/two.ts",
      "src/a/b/c/three.ts",
      "src/a/b/c/four.ts",
      "src/main.ts",
    ];

    expect(readOutlineOf(paths)).toEqual([
      {
        folder: "a/b",
        path: "a/b",
        fileCount: 4,
        children: [
          {
            folder: "c",
            path: "a/b/c",
            fileCount: 2,
            children: ["four.ts", "three.ts"],
          },
          "one.ts",
          "two.ts",
        ],
      },
      "main.ts",
    ]);
  });

  it("folds a folder holding one file into that file's row", () => {
    const paths = ["src/Kbd/index.tsx", "src/main.ts", "src/app.ts"];

    expect(readOutlineOf(paths)).toEqual([
      "Kbd/index.tsx",
      "app.ts",
      "main.ts",
    ]);
  });

  it("prefixes a lone file with its whole folded chain", () => {
    const paths = ["src/a/x.ts", "src/a/b/c/only.ts", "src/main.ts"];

    expect(readOutlineOf(paths)).toEqual([
      {
        folder: "a",
        path: "a",
        fileCount: 2,
        children: ["b/c/only.ts", "x.ts"],
      },
      "main.ts",
    ]);
  });

  it("lists folded files after folders and before direct files", () => {
    const paths = ["src/zz/lone.ts", "src/aa/one.ts", "src/aa/two.ts"];

    expect(readOutlineOf([...paths, "src/main.ts"])).toEqual([
      {
        folder: "aa",
        path: "aa",
        fileCount: 2,
        children: ["one.ts", "two.ts"],
      },
      "zz/lone.ts",
      "main.ts",
    ]);
  });

  it("counts every file under a folder, nested ones included", () => {
    const paths = ["src/a/one.ts", "src/a/b/two.ts", "src/a/b/three.ts"];

    expect(readOutlineOf([...paths, "src/main.ts"])).toEqual([
      {
        folder: "a",
        path: "a",
        fileCount: 3,
        children: [
          {
            folder: "b",
            path: "a/b",
            fileCount: 2,
            children: ["three.ts", "two.ts"],
          },
          "one.ts",
        ],
      },
      "main.ts",
    ]);
  });

  it("builds files at the root with no folder rows", () => {
    expect(readOutlineOf(["src/b.ts", "src/a.ts"])).toEqual(["a.ts", "b.ts"]);
  });

  it("builds an empty tree from no files", () => {
    expect(buildFileTree([], "")).toEqual([]);
  });
});

const MIXED_PATHS = [
  "src/main.ts",
  "src/zz/lone.ts",
  "src/aa/two.ts",
  "src/aa/deep/three.ts",
  "src/aa/deep/four.ts",
  "src/aa/one.ts",
];

function buildTreeOf(paths: readonly string[]): FileTreeNode[] {
  const files = deriveFiles(paths);
  return buildFileTree(files, readSharedRoot(files));
}

function readPaths(files: readonly ChangedFile[]): string[] {
  return files.map((file) => file.path);
}

describe("flattenFileTree", () => {
  it("lists every file once, in the order the tree shows them", () => {
    const listed = flattenFileTree(buildTreeOf(MIXED_PATHS));

    expect(readPaths(listed)).toEqual([
      "src/aa/deep/four.ts",
      "src/aa/deep/three.ts",
      "src/aa/one.ts",
      "src/aa/two.ts",
      "src/zz/lone.ts",
      "src/main.ts",
    ]);
  });

  it("flattens an empty tree to no files", () => {
    expect(flattenFileTree([])).toEqual([]);
  });
});

function readFilteredOutline(query: string): TreeOutline[] {
  const tree = buildTreeOf(MIXED_PATHS);
  return shapeOutline(filterFileTree(tree, query));
}

describe("filterFileTree", () => {
  it("keeps matching files under the folders that still hold one", () => {
    expect(readFilteredOutline("o")).toEqual([
      {
        folder: "aa",
        path: "aa",
        fileCount: 3,
        children: [
          {
            folder: "deep",
            path: "aa/deep",
            fileCount: 1,
            children: ["four.ts"],
          },
          "one.ts",
          "two.ts",
        ],
      },
      "zz/lone.ts",
    ]);
  });

  it("drops folders the filter empties", () => {
    expect(readFilteredOutline("main")).toEqual(["main.ts"]);
  });

  it("matches on the whole path, folders included", () => {
    expect(readFilteredOutline("deep/")).toEqual([
      {
        folder: "aa",
        path: "aa",
        fileCount: 2,
        children: [
          {
            folder: "deep",
            path: "aa/deep",
            fileCount: 2,
            children: ["four.ts", "three.ts"],
          },
        ],
      },
    ]);
  });

  it("matches without regard to case", () => {
    expect(readFilteredOutline("  MAIN.TS ")).toEqual(["main.ts"]);
  });

  it("filters every file out when none matches", () => {
    expect(readFilteredOutline("nothing-like-this")).toEqual([]);
  });

  it("returns the same tree for a blank query", () => {
    const tree = buildTreeOf(MIXED_PATHS);

    expect(filterFileTree(tree, "")).toBe(tree);
    expect(filterFileTree(tree, "  \t ")).toBe(tree);
  });

  it("keeps the tree order for the files it keeps", () => {
    const tree = filterFileTree(buildTreeOf(MIXED_PATHS), "n");
    const listed = flattenFileTree(tree);

    expect(readPaths(listed)).toEqual([
      "src/aa/one.ts",
      "src/zz/lone.ts",
      "src/main.ts",
    ]);
  });
});
