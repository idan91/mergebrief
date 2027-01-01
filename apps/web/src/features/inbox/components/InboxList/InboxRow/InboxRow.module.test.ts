import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { SMALL_MOBILE_BREAKPOINT_PX } from "@web/hooks/useMobileViewport";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

const ROW_STYLESHEET = fileURLToPath(
  new URL("./InboxRow.module.scss", import.meta.url),
);
const REASON_STYLESHEET = fileURLToPath(
  new URL("./RowReason/RowReason.module.scss", import.meta.url),
);

const PHONE_MEDIA = `(width < ${String(SMALL_MOBILE_BREAKPOINT_PX)}px)`;

function readRules(): CompiledRule[] {
  return parseCompiledRules(compileStylesheet(ROW_STYLESHEET));
}

function readSelector(rule: CompiledRule): string {
  return rule.selectors.join(", ");
}

describe("InboxRow", () => {
  const rules = readRules();

  it("leads with the checkbox and the review mark, a column each", () => {
    const row = readDeclarations(rules, ".row");
    const lead = readDeclarations(rules, ".lead");
    const mark = readDeclarations(rules, ".mark");
    const main = readDeclarations(rules, ".main");

    expect(row.get("grid-template-columns")).toBe(
      "20px 20px minmax(0, 1fr) auto",
    );
    expect(lead.get("grid-column")).toBe("1");
    expect(mark.get("grid-column")).toBe("2");
    expect(main.get("grid-column")).toBe("3");
  });

  it("fills a ticked row with the medium accent tint", () => {
    const selected = readDeclarations(rules, ".row[data-selected=true]");

    expect(selected.get("--row-bg")).toBe("var(--color-accent-tint-medium)");
    expect(selected.get("background")).toBe("var(--row-bg)");
  });
});

describe("InboxRow on a phone", () => {
  const rules = readRules();
  const reasonRules = parseCompiledRules(compileStylesheet(REASON_STYLESHEET));

  it("lets the title take two lines and no more", () => {
    const title = readDeclarations(rules, ".title", PHONE_MEDIA);
    const titleText = readDeclarations(rules, ".titleText", PHONE_MEDIA);

    expect(title.get("block-size")).toBe("auto");
    expect(title.get("max-block-size")).toBe("2lh");
    expect(titleText.get("-webkit-line-clamp")).toBe("2");
    expect(titleText.get("white-space")).toBe("normal");
  });

  it("keeps the held reason visible on a line of its own", () => {
    const hiding = rules.filter(
      (rule) =>
        readSelector(rule).includes(".reason") &&
        rule.declarations.get("display") === "none",
    );
    const reason = readDeclarations(rules, ".sub > .reason", PHONE_MEDIA);
    const wrapping = readDeclarations(rules, ".sub:has(.reason)", PHONE_MEDIA);

    expect(hiding.map(readSelector)).toEqual([]);
    expect(reason.get("flex-basis")).toBe("100%");
    expect(wrapping.get("flex-wrap")).toBe("wrap");
    expect(wrapping.get("block-size")).toBe("auto");
  });

  it("holds the meta line to one line while the reason wraps", () => {
    const meta = readDeclarations(rules, ".meta", PHONE_MEDIA);

    expect(meta.get("display")).toBe("flex");
    expect(meta.get("flex")).toBe("1 1 100%");
    expect(meta.has("flex-wrap")).toBe(false);
    expect(meta.get("overflow-x")).toBe("clip");
  });

  it("caps the reason at two lines", () => {
    const text = readDeclarations(reasonRules, ".text", PHONE_MEDIA);

    expect(text.get("-webkit-line-clamp")).toBe("2");
  });

  it("moves the states and actions to their own line under the text", () => {
    const main = readDeclarations(rules, ".main", PHONE_MEDIA);
    const end = readDeclarations(rules, ".end", PHONE_MEDIA);

    expect(main.get("grid-column")).toBe("3/-1");
    expect(end.get("grid-row")).toBe("2");
    expect(end.get("grid-column")).toBe("3/-1");
  });

  it("keeps the desktop row's meta items inline beside the reason", () => {
    const meta = readDeclarations(rules, ".meta");

    expect(meta.get("display")).toBe("contents");
  });
});
