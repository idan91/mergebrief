import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readContainerDeclarations,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

/** The phone query's second branch: a phone held sideways is wider than the portrait breakpoint. */
const SIDEWAYS_PHONE = /orientation:\s*landscape/;
const PORTRAIT_WIDTH = /width\s*(<=|>)\s*880px/;
const ONE_COLUMN = "minmax(0, 1fr)";
/** The toolbar's own width under the split floor, `SPLIT_MIN_WIDTH_PX`. */
const NARROW_TOOLBAR = "(width < 500px)";

const SHEETS = {
  page: "./WaitCard.module.scss",
  list: "./DiffList/DiffList.module.scss",
  toolbar: "./DiffList/FilesToolbar/FilesToolbar.module.scss",
  filter: "./FilterField/FilterField.module.scss",
  rail: "./FileRail/FileRail.module.scss",
  bar: "./TrackBar/TrackBar.module.scss",
} as const;

function readSheet(path: string): string {
  const file = fileURLToPath(new URL(path, import.meta.url));
  return compileStylesheet(file);
}

function readRules(path: string): CompiledRule[] {
  const css = readSheet(path);
  return parseCompiledRules(css);
}

function readOnPhone(path: string, selector: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const rule of readRules(path)) {
    const onPhone = SIDEWAYS_PHONE.test(rule.media ?? "");
    if (onPhone && rule.selectors.join(", ") === selector) {
      for (const [property, value] of rule.declarations) {
        declarations.set(property, value);
      }
    }
  }
  return declarations;
}

const ARRIVAL = "ink-settle var(--motion-base) var(--ease-out)";

function readArrival(path: string): string | undefined {
  const rules = readRules(path);
  return readDeclarations(rules, ".files[data-state=arrived]").get("animation");
}

describe("the wait page's arriving files", () => {
  it("eases the list and the rail in over the entrance time", () => {
    expect(readArrival(SHEETS.list)).toBe(ARRIVAL);
    expect(readArrival(SHEETS.rail)).toBe(ARRIVAL);
  });

  it("moves nothing as they arrive, so reduced motion needs no other form", () => {
    for (const sheet of [SHEETS.list, SHEETS.rail]) {
      const css = readSheet(sheet);
      expect(css).toMatch(
        /@keyframes ink-settle\s*\{\s*from\s*\{\s*opacity: 0\.35;\s*\}\s*\}/,
      );
    }
  });
});

describe("the wait page's view switch", () => {
  it("is left out of a toolbar too narrow for two sides", () => {
    const rules = readRules(SHEETS.toolbar);
    const narrow = readContainerDeclarations(
      rules,
      ".viewSwitch",
      NARROW_TOOLBAR,
    );

    expect(readDeclarations(rules, ".toolbar").get("container-type")).toBe(
      "inline-size",
    );
    expect(narrow.get("display")).toBe("none");
  });
});

describe("the room under the wait page's list", () => {
  it("ends the page on the last file, its lines still on screen", () => {
    const rules = readRules(SHEETS.list);

    expect(readDeclarations(rules, ".files").get("padding-block-end")).toBe(
      "calc(100dvh - var(--wait-bar-h) - var(--wait-last-file-h) - var(--space-9))",
    );
  });
});

describe("the wait page's phone layout", () => {
  it("drops the rail and its column on a phone held sideways too", () => {
    expect(readOnPhone(SHEETS.page, ".rail").get("display")).toBe("none");
    expect(
      readOnPhone(SHEETS.page, ".shell[data-variant=rail]").get(
        "grid-template-columns",
      ),
    ).toBe(ONE_COLUMN);
  });

  it("moves the filter into the list's toolbar wherever the rail is gone", () => {
    expect(readOnPhone(SHEETS.toolbar, ".filter").get("display")).toBe("block");
    expect(readOnPhone(SHEETS.filter, ".field").has("block-size")).toBe(true);
  });

  it("leaves the full row to the pinned phase track on every phone", () => {
    expect(readOnPhone(SHEETS.bar, ".pinnedParts").get("display")).toBe("none");
  });

  it("keeps no room for a rail pick under the list on a phone", () => {
    expect(readOnPhone(SHEETS.list, ".files").get("padding-block-end")).toBe(
      "0",
    );
  });

  it("switches nothing on the portrait width alone", () => {
    const widthOnly = Object.values(SHEETS)
      .flatMap(readRules)
      .filter((rule) => {
        const media = rule.media ?? "";
        return PORTRAIT_WIDTH.test(media) && !SIDEWAYS_PHONE.test(media);
      });

    expect(widthOnly).toEqual([]);
  });
});
