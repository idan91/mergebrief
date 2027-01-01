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
const END_STYLESHEET = fileURLToPath(
  new URL("./RowEnd/RowEnd.module.scss", import.meta.url),
);
const ACTIONS_STYLESHEET = fileURLToPath(
  new URL("./RowActions/RowActions.module.scss", import.meta.url),
);
const MARK_STYLESHEET = fileURLToPath(
  new URL("./RowMark/RowMark.module.scss", import.meta.url),
);
const CHECKBOX_STYLESHEET = fileURLToPath(
  new URL(
    "../../../../../components/Checkbox/Checkbox.module.scss",
    import.meta.url,
  ),
);
const TOKENS_STYLESHEET = fileURLToPath(
  new URL("../../../../../styles/tokens.scss", import.meta.url),
);

const PHONE_MEDIA = `(width < ${String(SMALL_MOBILE_BREAKPOINT_PX)}px)`;
const TOUCH_MEDIA = "(pointer: coarse)";
const MIN_TARGET_PX = 24;
const HALVES = 2;
const NARROW_PHONE_WIDTHS_PX = [320, 360, 390] as const;
const ROOT_FONT_PX = 16;
const INLINE_SIDES = 2;
const LENGTH = /^([\d.]+)(px|rem)$/;
const TOKEN_REFERENCE = /^var\((--[\w-]+)\)$/;
const TRACK_GAP = /\s+(?![^(]*\))/;
const FLOORED_TRACK = /^minmax\((.+), 1fr\)$/;

function readRules(): CompiledRule[] {
  return parseCompiledRules(compileStylesheet(ROW_STYLESHEET));
}

function readSelector(rule: CompiledRule): string {
  return rule.selectors.join(", ");
}

function givesWay(rule: CompiledRule): boolean {
  const flex = rule.declarations.get("flex");
  return rule.media === undefined && flex !== undefined && flex !== "none";
}

/** A px or rem length, or a token holding one, in px at the default font size. */
function readPixels(
  value: string | undefined,
  tokens: ReadonlyMap<string, string>,
): number {
  const token = TOKEN_REFERENCE.exec(value ?? "")?.[1];
  const length = token === undefined ? value : tokens.get(token);
  const [, amount, unit] = LENGTH.exec(length ?? "") ?? [];
  if (amount === undefined) {
    throw new Error(`not a px or rem length: ${String(value)}`);
  }
  return unit === "rem" ? Number(amount) * ROOT_FONT_PX : Number(amount);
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

  it("shortens the author and the repository before the number", () => {
    const rigid = readDeclarations(rules, ".sub > *, .sub :where(.meta) > *");
    const author = readDeclarations(rules, ".author");

    expect(rigid.get("flex")).toBe("none");
    expect(rules.filter(givesWay).map(readSelector)).toEqual([
      ".author",
      ".repo",
      ".sub > .reason",
    ]);
    expect(author.get("flex")).toBe("0 1 auto");
    expect(author.get("display")).toBe("grid");
    expect(author.get("grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(author.get("min-inline-size")).toBe("0");
    expect(author.get("overflow")).toBe("hidden");
  });
});

describe("InboxRow on a phone", () => {
  const rules = readRules();
  const reasonRules = parseCompiledRules(compileStylesheet(REASON_STYLESHEET));
  const endRules = parseCompiledRules(compileStylesheet(END_STYLESHEET));
  const actionsRules = parseCompiledRules(
    compileStylesheet(ACTIONS_STYLESHEET),
  );
  const markRules = parseCompiledRules(compileStylesheet(MARK_STYLESHEET));
  const checkboxRules = parseCompiledRules(
    compileStylesheet(CHECKBOX_STYLESHEET),
  );
  const tokens = readDeclarations(
    parseCompiledRules(compileStylesheet(TOKENS_STYLESHEET)),
    ":root",
  );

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
      "20px 20px minmax(5.5rem, 1fr) auto auto",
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

  it("shortens the generation label before the meta line's floor", () => {
    const states = readDeclarations(rules, ".states", PHONE_MEDIA);
    const status = readDeclarations(endRules, ".generation, .status");
    const generation = readDeclarations(endRules, ".generation", PHONE_MEDIA);
    const label = readDeclarations(endRules, ".label", PHONE_MEDIA);

    expect(states.get("min-inline-size")).toBe("0");
    expect(states.get("max-inline-size")).toBe("100%");
    expect(status.get("flex")).toBe("none");
    expect(status.get("white-space")).toBe("nowrap");
    expect(generation.get("flex")).toBe("0 1 auto");
    expect(generation.get("min-inline-size")).toBe("0");
    expect(label.get("min-inline-size")).toBe("0");
    expect(label.get("overflow")).toBe("hidden");
    expect(label.get("text-overflow")).toBe("ellipsis");
  });

  it.each(NARROW_PHONE_WIDTHS_PX)(
    "fits the meta line's floor beside the actions at %ipx",
    (width) => {
      const row = readDeclarations(rules, ".row", PHONE_MEDIA);
      const actions = readDeclarations(actionsRules, ".actions");
      const tracks = (row.get("grid-template-columns") ?? "").split(TRACK_GAP);
      const [leadTrack, markTrack, metaTrack] = tracks;
      const [, columnGap] = (row.get("gap") ?? "").split(" ");
      const floor = FLOORED_TRACK.exec(metaTrack ?? "")?.[1];
      const gaps = (tracks.length - 1) * readPixels(columnGap, tokens);
      const padding =
        INLINE_SIDES * readPixels(row.get("padding-inline"), tokens);
      const held =
        readPixels(leadTrack, tokens) +
        readPixels(markTrack, tokens) +
        readPixels(floor, tokens) +
        readPixels(actions.get("min-inline-size"), tokens);

      expect(width).toBeLessThan(SMALL_MOBILE_BREAKPOINT_PX);
      expect(held + gaps + padding).toBeLessThanOrEqual(width);
    },
  );

  it("leaves the review mark 24px of tap area beside the tick box's", () => {
    const row = readDeclarations(rules, ".row", PHONE_MEDIA);
    const lead = readDeclarations(rules, ".lead");
    const mark = readDeclarations(rules, ".mark");
    const tickArea = readDeclarations(
      checkboxRules,
      ":where(.root)::after",
      TOUCH_MEDIA,
    );
    const markArea = readDeclarations(
      markRules,
      ".mark:not([aria-hidden])::after",
      TOUCH_MEDIA,
    );
    const [leadTrack, markTrack] = (
      row.get("grid-template-columns") ?? ""
    ).split(TRACK_GAP);
    const [, columnGap] = (row.get("gap") ?? "").split(" ");
    const apart =
      readPixels(leadTrack, tokens) / HALVES +
      readPixels(columnGap, tokens) +
      readPixels(markTrack, tokens) / HALVES;
    const tickReach =
      readPixels(tickArea.get("min-inline-size"), tokens) / HALVES;
    const markReach =
      readPixels(markArea.get("min-inline-size"), tokens) / HALVES;

    expect(Number(lead.get("z-index"))).toBeGreaterThan(
      Number(mark.get("z-index")),
    );
    expect(apart + markReach - tickReach).toBeGreaterThanOrEqual(MIN_TARGET_PX);
  });

  it("keeps the desktop row's meta items inline beside the reason", () => {
    const meta = readDeclarations(rules, ".meta");

    expect(meta.get("display")).toBe("contents");
  });
});
