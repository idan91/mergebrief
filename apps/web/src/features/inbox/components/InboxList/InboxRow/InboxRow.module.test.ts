import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { SMALL_MOBILE_BREAKPOINT_PX } from "@web/hooks/useMobileViewport";
import {
  compileStylesheet,
  parseCompiledRules,
  readContainerDeclarations,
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
const ICON_BUTTON_STYLESHEET = fileURLToPath(
  new URL(
    "../../../../../components/IconButton/IconButton.module.scss",
    import.meta.url,
  ),
);
const LIST_STYLESHEET = fileURLToPath(
  new URL("../InboxList.module.scss", import.meta.url),
);
const TOKENS_STYLESHEET = fileURLToPath(
  new URL("../../../../../styles/tokens.scss", import.meta.url),
);

const PHONE_MEDIA = `(width < ${String(SMALL_MOBILE_BREAKPOINT_PX)}px)`;
const TOUCH_MEDIA = "(pointer: coarse)";
const MIN_TARGET_PX = 24;
const HALVES = 2;
const NARROW_LIST_REM = 23;
const NARROW_LIST = `(width < ${String(NARROW_LIST_REM)}rem)`;
const TIGHT_LIST_REM = 17;
const TIGHT_LIST = `(width < ${String(TIGHT_LIST_REM)}rem)`;
const NARROWEST_PHONE_PX = 320;
const ROOT_FONT_PX = 16;
const LARGEST_FONT_PX = 32;
const DEFAULT_FONTS_PX = [ROOT_FONT_PX, 20, 24, LARGEST_FONT_PX] as const;
/** The least share of its list's width a phone row's title keeps. */
const MIN_TITLE_SHARE = 1 / 3;
/** A phone's width beside the reader's default font size, both in px. */
const NARROW_PHONES = [
  [NARROWEST_PHONE_PX, ROOT_FONT_PX],
  [NARROWEST_PHONE_PX, 20],
  [360, ROOT_FONT_PX],
  [375, ROOT_FONT_PX],
  [390, ROOT_FONT_PX],
] as const;
/** Two phones' widths beside each default font size, both in px. */
const PHONE_TEXT_SIZES = [
  [NARROWEST_PHONE_PX, ROOT_FONT_PX],
  [NARROWEST_PHONE_PX, 20],
  [NARROWEST_PHONE_PX, 24],
  [NARROWEST_PHONE_PX, LARGEST_FONT_PX],
  [375, ROOT_FONT_PX],
  [375, 20],
  [375, 24],
  [375, LARGEST_FONT_PX],
] as const;
const INLINE_SIDES = 2;
const LENGTH = /^([\d.]+)(px|rem)?$/;
const TOKEN_REFERENCE = /^var\((--[\w-]+)\)$/;
const TRACK_GAP = /\s+(?![^(]*\))/;
const ACTION_TAP_AREA = ".actions > :is(a, button)::after";

function readRules(): CompiledRule[] {
  return parseCompiledRules(compileStylesheet(ROW_STYLESHEET));
}

function readSelector(rule: CompiledRule): string {
  return rule.selectors.join(", ");
}

function givesWay(rule: CompiledRule): boolean {
  const flex = rule.declarations.get("flex");
  const shrinks =
    rule.media === undefined && flex !== undefined && flex !== "none";
  return shrinks;
}

/** What the phone rules inside a list-width container query, the narrow list's unless named, declare for `selector`. */
function readNarrowListDeclarations(
  rules: readonly CompiledRule[],
  selector: string,
  container = NARROW_LIST,
): Map<string, string> {
  const onPhone = rules
    .filter((rule) => rule.media === PHONE_MEDIA)
    .map((rule) => ({ ...rule, media: undefined }));
  return readContainerDeclarations(onPhone, selector, container);
}

/** A px or rem length, a bare zero, or a token holding one, in px at `rootFont`. */
function readPixels(
  value: string | undefined,
  tokens: ReadonlyMap<string, string>,
  rootFont = ROOT_FONT_PX,
): number {
  const token = TOKEN_REFERENCE.exec(value ?? "")?.[1];
  const length = token === undefined ? value : tokens.get(token);
  const [, amount, unit] = LENGTH.exec(length ?? "") ?? [];
  if (amount === undefined) {
    throw new Error(`not a px or rem length: ${String(value)}`);
  }
  return unit === "rem" ? Number(amount) * rootFont : Number(amount);
}

describe("InboxRow", () => {
  const rules = readRules();

  it("leads with the checkbox and the review mark, a column each", () => {
    const row = readDeclarations(rules, ".row");
    const lead = readDeclarations(rules, ".lead");
    const mark = readDeclarations(rules, ".mark");
    const main = readDeclarations(rules, ".main");

    expect(row.get("grid-template-columns")).toBe(
      "1.25rem 1.25rem minmax(0, 1fr) auto",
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
  const iconButtonRules = parseCompiledRules(
    compileStylesheet(ICON_BUTTON_STYLESHEET),
  );
  const listRules = parseCompiledRules(compileStylesheet(LIST_STYLESHEET));
  const tokenRules = parseCompiledRules(compileStylesheet(TOKENS_STYLESHEET));
  const tokens = readDeclarations(tokenRules, ":root");
  const phoneTokens = readDeclarations(tokenRules, ":root", PHONE_MEDIA);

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
      "1.25rem 1.25rem minmax(0, 1fr) auto auto",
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

  it("shortens the generation label when the states outgrow their room", () => {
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

  it("gives the states a line of their own in a narrow list", () => {
    const states = readNarrowListDeclarations(rules, ".states:has(> *)");
    const meta = readNarrowListDeclarations(
      rules,
      ".row:has(.states > *) .meta",
    );

    expect(states.get("grid-row")).toBe("auto");
    expect(states.get("grid-column")).toBe("3/-1");
    expect(states.get("justify-self")).toBe("start");
    expect(meta.get("grid-column")).toBe("1/-1");
  });

  it.each(NARROW_PHONES)(
    "takes a %ipx phone's list at a %ipx default font for a narrow one",
    (width, rootFont) => {
      const gutter = readPixels(
        phoneTokens.get("--page-gutter"),
        tokens,
        rootFont,
      );
      const listRem = (width - INLINE_SIDES * gutter) / rootFont;

      expect(listRem).toBeLessThan(NARROW_LIST_REM);
    },
  );

  it("gives the actions a line of their own in a list under 17rem", () => {
    const titleText = readNarrowListDeclarations(
      rules,
      ".titleText",
      TIGHT_LIST,
    );
    const actions = readNarrowListDeclarations(rules, ".actions", TIGHT_LIST);

    expect(titleText.get("grid-column")).toBe("1/-1");
    expect(actions.get("grid-row")).toBe("auto");
    expect(actions.get("grid-column")).toBe("1/-1");
    expect(actions.get("justify-self")).toBe("end");
  });

  it.each(PHONE_TEXT_SIZES)(
    "leaves a %ipx phone's title a third of its list at a %ipx font",
    (width, rootFont) => {
      const row = readDeclarations(rules, ".row", PHONE_MEDIA);
      const actions = readDeclarations(actionsRules, ".actions");
      const phoneActions = readDeclarations(
        actionsRules,
        ".actions",
        PHONE_MEDIA,
      );
      const link = readDeclarations(actionsRules, ".link");
      const menuButton = readDeclarations(
        iconButtonRules,
        ".iconButton[data-size=md]",
      );
      const frame = readDeclarations(listRules, ".lists");
      const tightTitle = readNarrowListDeclarations(
        rules,
        ".titleText",
        TIGHT_LIST,
      );
      const tightActions = readNarrowListDeclarations(
        rules,
        ".actions",
        TIGHT_LIST,
      );
      const [frameEdge] = (frame.get("border") ?? "").split(" ");
      const [leadTrack, markTrack] = (
        row.get("grid-template-columns") ?? ""
      ).split(TRACK_GAP);
      const [, columnGap] = (row.get("gap") ?? "").split(" ");
      const readLength = (value: string | undefined): number =>
        readPixels(value, tokens, rootFont);
      const list =
        width - INLINE_SIDES * readLength(phoneTokens.get("--page-gutter"));
      const inside =
        list -
        INLINE_SIDES *
          (readLength(frameEdge) + readLength(row.get("padding-inline")));
      const gap = readLength(columnGap);
      const controls =
        readLength(link.get("inline-size")) +
        readLength(phoneActions.get("gap")) +
        readLength(menuButton.get("inline-size"));
      const actionsRoom = Math.max(
        controls,
        readLength(actions.get("min-inline-size")),
      );
      const ownLine =
        list < TIGHT_LIST_REM * rootFont &&
        tightTitle.get("grid-column") === "1/-1" &&
        tightActions.get("grid-row") === "auto";
      const beside = ownLine ? 0 : gap + actionsRoom;
      const title =
        inside -
        readLength(leadTrack) -
        gap -
        readLength(markTrack) -
        gap -
        beside;

      expect(actionsRoom).toBeLessThanOrEqual(inside);
      expect(title).toBeGreaterThanOrEqual(list * MIN_TITLE_SHARE);
    },
  );

  it.each(DEFAULT_FONTS_PX)(
    "keeps the tick box's tap area off the mark's middle at a %ipx font",
    (rootFont) => {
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
      const tightLead = [".row", ".lead", ".mark"].flatMap((selector) => [
        ...readNarrowListDeclarations(rules, selector, TIGHT_LIST).keys(),
      ]);
      const readLength = (value: string | undefined): number =>
        readPixels(value, tokens, rootFont);
      const apart =
        readLength(leadTrack) / HALVES +
        readLength(columnGap) +
        readLength(markTrack) / HALVES;
      const tickReach = readLength(tickArea.get("min-inline-size")) / HALVES;
      const markReach = readLength(markArea.get("min-inline-size")) / HALVES;

      expect(Number(lead.get("z-index"))).toBeGreaterThan(
        Number(mark.get("z-index")),
      );
      expect(tightLead).toEqual([]);
      expect(tickReach).toBeLessThan(apart);
      expect(apart + markReach - tickReach).toBeGreaterThanOrEqual(
        MIN_TARGET_PX,
      );
    },
  );

  it.each(DEFAULT_FONTS_PX)(
    "keeps a row's tap areas under the divider above it at a %ipx font",
    (rootFont) => {
      const row = readDeclarations(rules, ".row", PHONE_MEDIA);
      const lead = readDeclarations(rules, ".lead", PHONE_MEDIA);
      const title = readDeclarations(rules, ".title", PHONE_MEDIA);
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
      const readLength = (value: string | undefined): number =>
        readPixels(value, tokens, rootFont);
      const firstLine = Math.max(
        readLength(lead.get("min-block-size")),
        readLength(title.get("line-height")),
      );
      const middle = readLength(row.get("padding-block")) + firstLine / HALVES;
      const tickReach = readLength(tickArea.get("min-block-size")) / HALVES;
      const markReach = readLength(markArea.get("min-block-size")) / HALVES;

      expect(tickReach).toBeLessThanOrEqual(middle);
      expect(markReach).toBeLessThanOrEqual(middle);
    },
  );

  it.each(DEFAULT_FONTS_PX)(
    "keeps a row's tap areas over the divider below it at a %ipx font",
    (rootFont) => {
      const row = readDeclarations(rules, ".row", PHONE_MEDIA);
      const lead = readDeclarations(rules, ".lead", PHONE_MEDIA);
      const meta = readDeclarations(rules, ".meta", PHONE_MEDIA);
      const link = readDeclarations(actionsRules, ".link");
      const actionArea = actionsRules.find(
        (rule) => readSelector(rule) === ACTION_TAP_AREA,
      );
      const tickArea = readDeclarations(
        checkboxRules,
        ":where(.root)::after",
        TOUCH_MEDIA,
      );
      const [rowGap] = (row.get("gap") ?? "").split(" ");
      const readLength = (value: string | undefined): number =>
        readPixels(value, tokens, rootFont);
      const padding = readLength(row.get("padding-block"));
      const firstLine = readLength(lead.get("min-block-size"));
      const tickOverhang =
        (readLength(tickArea.get("min-block-size")) - firstLine) / HALVES;
      const shortestRest =
        readLength(rowGap) + readLength(meta.get("block-size")) + padding;
      const actionOverhang =
        (readLength(actionArea?.declarations.get("min-block-size")) -
          readLength(link.get("block-size"))) /
        HALVES;

      expect(tickOverhang).toBeLessThanOrEqual(shortestRest);
      expect(actionOverhang).toBeLessThanOrEqual(padding);
    },
  );

  it("keeps the desktop row's meta items inline beside the reason", () => {
    const meta = readDeclarations(rules, ".meta");

    expect(meta.get("display")).toBe("contents");
  });
});
