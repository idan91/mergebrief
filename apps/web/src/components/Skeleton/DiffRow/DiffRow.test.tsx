// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
import { SkeletonSideKinds, type SkeletonDiffRow } from "../types";
import { makeSkeletonSide } from "../utils";
import { DiffRow } from ".";

afterEach(cleanup);

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const rules = parseCompiledRules(
  compileStylesheet(join(TEST_DIR, "DiffRow.module.scss")),
);
const HATCH_STRENGTH =
  /var\(--color-line-strong\) (\d+)%, transparent\) 6px 7px/;
const CONTEXT = makeSkeletonSide(SkeletonSideKinds.CONTEXT, 30, 2, 0);
const ADDED = makeSkeletonSide(SkeletonSideKinds.ADDED, 30, 2, 0);
const EMPTY = makeSkeletonSide(SkeletonSideKinds.EMPTY, 0, 0, 0);

function readHatchStrength(path: string): string | undefined {
  const sheet = readFileSync(join(TEST_DIR, path), "utf8");
  return HATCH_STRENGTH.exec(sheet)?.[1];
}

function renderCells(row: SkeletonDiffRow, split: boolean): string[] {
  const { container } = render(<DiffRow row={row} split={split} />);
  const cells = container.firstElementChild?.children ?? [];
  return [...cells].map((cell) => cell.getAttribute("data-variant") ?? "");
}

describe("DiffRow", () => {
  it("draws both line numbers and the code in the unified view", () => {
    const row = { span: 1, left: CONTEXT, right: CONTEXT };

    expect(renderCells(row, false)).toEqual(["context", "context", "context"]);
  });

  it("draws an added row's old line number blank", () => {
    expect(renderCells({ span: 1, left: ADDED }, false)).toEqual([
      "empty",
      "added",
      "added",
    ]);
  });

  it("draws each side's number and code in the split view", () => {
    const row = { span: 1, left: EMPTY, right: ADDED };

    expect(renderCells(row, true)).toEqual([
      "empty",
      "empty",
      "added",
      "added",
    ]);
  });

  it("draws a row with one side unified under the split view", () => {
    expect(renderCells({ span: 1, left: CONTEXT }, true)).toHaveLength(3);
  });

  it("draws no wrapped line for a caller that names no wrap column", () => {
    const wide = makeSkeletonSide(SkeletonSideKinds.CONTEXT, 400, 0, 0);
    const { container } = render(
      <DiffRow row={{ span: 3, left: wide }} split={false} />,
    );

    expect(container.querySelectorAll("i")).toHaveLength(0);
  });

  it("keeps the Brief's rail unless its caller's table draws none", () => {
    const unified = readDeclarations(rules, ".code[data-view=unified]");
    const split = readDeclarations(rules, ".code[data-view=split]");

    expect(unified.get("padding-inline-start")).toBe(
      "var(--skeleton-rail, 0.875rem)",
    );
    expect(split.get("grid-template-columns")).toBe(
      "var(--skeleton-rail, 0.875rem) 2.625rem minmax(0, 1fr) var(--skeleton-rail, 0.875rem) 2.625rem minmax(0, 1fr)",
    );
  });

  it("sets the diff's own type, so a column is a character", () => {
    const code = readDeclarations(rules, ".code");

    expect(code.get("font-family")).toBe("var(--font-mono)");
    expect(code.get("font-size")).toBe("var(--font-size-2)");
  });

  it("hatches an empty side as softly as the split table does", () => {
    const table = readHatchStrength(
      "../../DiffRows/SplitRows/SplitRows.module.scss",
    );
    const number = readHatchStrength("DiffRow.module.scss");
    const code = readHatchStrength("DiffText/DiffText.module.scss");

    expect(table).toBe("55");
    expect([number, code]).toEqual([table, table]);
  });
});
