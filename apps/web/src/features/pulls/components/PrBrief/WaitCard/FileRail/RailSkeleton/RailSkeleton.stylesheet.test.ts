import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const TREE_ROW_HEIGHT = "var(--wait-tree-row-h)";
const ROW_INSET = "calc(var(--space-3) + var(--tree-depth) * var(--space-4))";
const ROW_START = "var(--tree-inset)";
const FILE_START = "calc(var(--tree-inset) + var(--space-4) + var(--space-3))";

function readRules(relativePath: string) {
  const file = fileURLToPath(new URL(relativePath, import.meta.url));
  return parseCompiledRules(compileStylesheet(file));
}

const skeleton = readRules("./RailSkeleton.module.scss");
const tree = readRules("../../FileTree/FileTree.module.scss");
const skeletonRow = readDeclarations(skeleton, ".row");
const skeletonFile = readDeclarations(skeleton, ".row[data-variant=file]");
const treeRow = readDeclarations(tree, ".row");
const treeFile = readDeclarations(tree, ".row[data-variant=file]");

describe("RailSkeleton stylesheet", () => {
  it("holds the facts' line the way the list holds its count's", () => {
    const facts = readDeclarations(skeleton, ".facts");
    const strut = readDeclarations(skeleton, ".facts::before");

    expect(facts.get("min-block-size")).toBe("1lh");
    expect(strut.size).toBe(0);
  });

  it("draws a row as tall as the tree draws one", () => {
    expect(treeRow.get("block-size")).toBe(TREE_ROW_HEIGHT);
    expect(skeletonRow.get("block-size")).toBe(TREE_ROW_HEIGHT);
  });

  it("starts a row where the tree starts one at its depth", () => {
    expect(treeRow.get("--tree-inset")).toBe(ROW_INSET);
    expect(treeRow.get("padding-inline-start")).toBe(ROW_START);
    expect(skeletonRow.get("--tree-inset")).toBe(ROW_INSET);
    expect(skeletonRow.get("padding-inline-start")).toBe(ROW_START);
  });

  it("starts a file where the tree starts one", () => {
    expect(treeFile.get("padding-inline-start")).toBe(FILE_START);
    expect(skeletonFile.get("padding-inline-start")).toBe(FILE_START);
  });

  it("sets a folder at the top of the tree and a file one step in", () => {
    expect(skeletonRow.get("--tree-depth")).toBe("0");
    expect(skeletonFile.get("--tree-depth")).toBe("1");
  });
});
