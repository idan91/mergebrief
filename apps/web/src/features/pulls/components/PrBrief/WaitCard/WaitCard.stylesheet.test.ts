import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

/** The phone query's second branch: a phone held sideways is wider than the portrait breakpoint. */
const SIDEWAYS_PHONE = /orientation:\s*landscape/;
const PORTRAIT_WIDTH = /width\s*(<=|>)\s*880px/;
const ONE_COLUMN = "minmax(0, 1fr)";

const SHEETS = {
  page: "./WaitCard.module.scss",
  list: "./DiffList/DiffList.module.scss",
  toolbar: "./DiffList/FilesToolbar/FilesToolbar.module.scss",
  filter: "./FilterField/FilterField.module.scss",
  rail: "./FileRail/FileRail.module.scss",
} as const;

function resolveFile(path: string): string {
  return fileURLToPath(new URL(path, import.meta.url));
}

function readRules(path: string): CompiledRule[] {
  return parseCompiledRules(compileStylesheet(resolveFile(path)));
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

describe("the wait page's arriving files", () => {
  it("eases the list and the rail in over the entrance time", () => {
    expect(
      readDeclarations(
        readRules(SHEETS.list),
        ".files[data-state=arrived]",
      ).get("animation"),
    ).toBe(ARRIVAL);
    expect(
      readDeclarations(
        readRules(SHEETS.rail),
        ".files[data-state=arrived]",
      ).get("animation"),
    ).toBe(ARRIVAL);
  });

  it("moves nothing as they arrive, so reduced motion needs no other form", () => {
    for (const sheet of [SHEETS.list, SHEETS.rail]) {
      expect(compileStylesheet(resolveFile(sheet))).toMatch(
        /@keyframes ink-settle\s*\{\s*from\s*\{\s*opacity: 0\.35;\s*\}\s*\}/,
      );
    }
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
