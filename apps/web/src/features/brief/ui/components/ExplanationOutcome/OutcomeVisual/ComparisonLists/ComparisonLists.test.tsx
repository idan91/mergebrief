// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { render } from "@testing-library/react";
import {
  ExplanationVisualChanges,
  type ComparisonEntry,
} from "types/explanation";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  scopeCompiledRules,
} from "@web/test/compiled-css";
import { ComparisonLists } from ".";
import styles from "./ComparisonLists.module.scss";

const TEST_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const STYLESHEET = join(TEST_DIRECTORY, "ComparisonLists.module.scss");
const rules = parseCompiledRules(compileStylesheet(STYLESHEET));
const textColumnSelectors = scopeCompiledRules(rules, styles)
  .filter((rule) => rule.declarations.get("grid-column") === "2")
  .flatMap((rule) => rule.selectors);

const MARKED: readonly ComparisonEntry[] = [
  { text: "Sign out", change: ExplanationVisualChanges.REMOVED },
  { text: "Theme" },
  { text: "Open `every` session", change: ExplanationVisualChanges.ADDED },
];
const PLAIN: readonly ComparisonEntry[] = [
  { text: "Theme" },
  { text: "Language" },
];

/** The text of every element the stylesheet moves beside the column of marks. */
function readTextColumn(
  before: readonly ComparisonEntry[],
  after: readonly ComparisonEntry[],
): (string | null)[] {
  const { container } = render(
    <ComparisonLists before={before} after={after} />,
  );
  const placed = [...container.querySelectorAll("*")].filter((element) =>
    textColumnSelectors.some((selector) => element.matches(selector)),
  );
  return placed.map((element) => element.textContent);
}

describe("ComparisonLists stylesheet", () => {
  it("lines up every entry's text on a side that marks a change", () => {
    expect(readTextColumn(MARKED, PLAIN)).toEqual([
      "Sign out",
      "Theme",
      "Open every session",
    ]);
  });

  it("keeps no column for marks where nothing changed", () => {
    expect(readTextColumn(PLAIN, PLAIN)).toEqual([]);
  });

  it("names a class or a tag in every step after a has rule", () => {
    const tails = rules
      .flatMap((rule) => rule.selectors)
      .filter((selector) => selector.includes(":has("))
      .map((selector) => selector.slice(selector.lastIndexOf(")") + 1));

    expect(tails).toEqual([" dd", " dd > .entry"]);
  });
});
