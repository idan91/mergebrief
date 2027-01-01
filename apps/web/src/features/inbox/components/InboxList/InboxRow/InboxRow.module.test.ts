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

  it("steps a leaving row's words down like an unreachable row's", () => {
    const quiet = readDeclarations(
      rules,
      [
        ".row[data-unreachable=true] .titleText",
        ".row[data-unreachable=true] .sub",
        ".row:has(.actions[data-leaving=true]) .titleText",
        ".row:has(.actions[data-leaving=true]) .sub",
      ].join(", "),
    );

    expect(quiet.get("color")).toBe("var(--color-text-3)");
  });

  it("drops the code wash under a ticked row's stepped-down title", () => {
    const code = readDeclarations(rules, ".titleText code");
    const quiet = readDeclarations(
      rules,
      [
        ".row[data-selected=true][data-unreachable=true]",
        ".row[data-selected=true]:has(.actions[data-leaving=true])",
      ].join(", "),
    );

    expect(code.get("background")).toBe("var(--row-code-wash)");
    expect(quiet.get("--row-code-wash")).toBe("transparent");
  });
});

describe("InboxRow on a phone", () => {
  const rules = readRules();
  const reasonRules = parseCompiledRules(compileStylesheet(REASON_STYLESHEET));

  it("lets the title take two lines and no more", () => {
    const titleText = readDeclarations(rules, ".titleText", PHONE_MEDIA);

    expect(titleText.get("max-block-size")).toBe("2lh");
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
    const held = readDeclarations(
      rules,
      ".row:has(.reason) .main",
      PHONE_MEDIA,
    );

    expect(hiding.map(readSelector)).toEqual([]);
    expect(reason.get("grid-row")).toBe("3");
    expect(reason.get("grid-column")).toBe("1/-1");
    expect(held.get("grid-row")).toBe("1/span 3");
  });

  it("gives the chips a line of their own, so the title keeps its width", () => {
    const title = readDeclarations(rules, ".title", PHONE_MEDIA);
    const chips = readDeclarations(rules, ".chips", PHONE_MEDIA);
    const chipped = readDeclarations(
      rules,
      ".row:has(.chips) .main",
      PHONE_MEDIA,
    );
    const reason = readDeclarations(
      rules,
      ".row:has(.chips) .sub > .reason",
      PHONE_MEDIA,
    );
    const both = readDeclarations(
      rules,
      ".row:has(.chips):has(.reason) .main",
      PHONE_MEDIA,
    );

    expect(title.get("display")).toBe("contents");
    expect(chips.get("grid-row")).toBe("3");
    expect(chips.get("grid-column")).toBe("1/-1");
    expect(chipped.get("grid-row")).toBe("1/span 3");
    expect(reason.get("grid-row")).toBe("4");
    expect(both.get("grid-row")).toBe("1/span 4");
  });

  it("holds the meta line to one line under the title and the actions", () => {
    const meta = readDeclarations(rules, ".meta", PHONE_MEDIA);

    expect(meta.get("display")).toBe("flex");
    expect(meta.get("grid-row")).toBe("2");
    expect(meta.get("grid-column")).toBe("1/-1");
    expect(meta.has("flex-wrap")).toBe(false);
    expect(meta.get("overflow-x")).toBe("clip");
  });

  it("caps the reason at two lines", () => {
    const text = readDeclarations(reasonRules, ".text", PHONE_MEDIA);

    expect(text.get("-webkit-line-clamp")).toBe("2");
  });

  it("puts the actions beside the title", () => {
    const row = readDeclarations(rules, ".row", PHONE_MEDIA);
    const main = readDeclarations(rules, ".main", PHONE_MEDIA);
    const titleText = readDeclarations(rules, ".titleText", PHONE_MEDIA);
    const actions = readDeclarations(rules, ".actions", PHONE_MEDIA);

    expect(row.get("grid-template-columns")).toBe(
      "20px 20px minmax(0, 1fr) auto auto",
    );
    expect(main.get("grid-column")).toBe("3/-1");
    expect(main.get("grid-template")).toBe("subgrid/subgrid");
    expect(titleText.get("grid-column")).toBe("1/span 2");
    expect(actions.get("grid-row")).toBe("1");
    expect(actions.get("grid-column")).toBe("5");
  });

  it("ends the second line with the states, in room the meta gives up", () => {
    const states = readDeclarations(rules, ".states", PHONE_MEDIA);
    const beside = readDeclarations(
      rules,
      ".row:has(.states > *) .meta",
      PHONE_MEDIA,
    );

    expect(states.get("grid-row")).toBe("2");
    expect(states.get("grid-column")).toBe("4/-1");
    expect(states.get("justify-self")).toBe("end");
    expect(beside.get("grid-column")).toBe("1");
  });

  it("keeps the desktop row's meta items inline beside the reason", () => {
    const meta = readDeclarations(rules, ".meta");

    expect(meta.get("display")).toBe("contents");
  });
});
