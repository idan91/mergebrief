import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

function readSheetRules(relativePath: string): CompiledRule[] {
  const path = fileURLToPath(new URL(relativePath, import.meta.url));
  return parseCompiledRules(compileStylesheet(path));
}

describe("SuggestionCard stylesheet", () => {
  it("hands the phone number cells the card's own line box", () => {
    const row = readDeclarations(
      readSheetRules("./SuggestionCard.module.scss"),
      ".suggestionDiff tbody tr",
    );
    const phoneNumber = readSheetRules(
      "../../DiffRows/DiffRows.module.scss",
    ).find(
      (rule) =>
        rule.media?.includes("width <=") === true &&
        rule.selectors.includes(".line > .lineNumber"),
    );

    expect(row.get("--diff-line-box")).toBe(
      `calc(var(--font-size-2) * ${String(row.get("line-height"))})`,
    );
    expect(phoneNumber?.declarations.get("line-height")).toBe(
      "var(--diff-line-box)",
    );
  });
});
