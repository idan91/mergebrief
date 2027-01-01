import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const CARD_STYLESHEET = fileURLToPath(
  new URL("./ChunkCard.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(CARD_STYLESHEET));
const ICON_STYLESHEET = fileURLToPath(
  new URL(
    "../../../../../../../components/Icon/Icon.module.scss",
    import.meta.url,
  ),
);
const iconRules = parseCompiledRules(compileStylesheet(ICON_STYLESHEET));

const TOP_RADII = ["border-start-start-radius", "border-start-end-radius"];
const MOTION = "var(--motion-base) var(--ease-out)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const PHONE_MEDIA = "(max-width: 880px)";
const LANDSCAPE_QUERY = "(orientation: landscape)";
const ANY_PHONE_WIDTH = "(width <= 880px)";
const CODE_PENDING = "[data-code-pending]";
const AWAITS_VIEWPORT = ".chunk[data-awaits-viewport]";
const CLOSED_CARET_TURN = "270";

function readTopRadii(selector: string): (string | undefined)[] {
  const declarations = readDeclarations(rules, selector);
  return TOP_RADII.map((property) => declarations.get(property));
}

describe("ChunkCard stylesheet", () => {
  it("shows the chunk tools while keyboard focus is in the head", () => {
    const reveal = rules.find((rule) =>
      rule.selectors.some(
        (selector) =>
          selector.includes(".head:has(:focus-visible)") &&
          selector.includes(".tools"),
      ),
    );

    expect(reveal?.declarations.get("opacity")).toBe("1");
  });

  it("rounds the head's top corners at rest", () => {
    expect(readTopRadii(".head")).toEqual([
      "var(--radius-lg)",
      "var(--radius-lg)",
    ]);
  });

  it("squares the head's top corners only while it is stuck", () => {
    const squared = rules.filter((rule) =>
      TOP_RADII.some((property) => rule.declarations.get(property) === "0"),
    );

    expect(readTopRadii(".head[data-stuck]")).toEqual(["0", "0"]);
    expect(squared.flatMap((rule) => rule.selectors)).toEqual([
      ".head[data-stuck]",
    ]);
  });

  it("gives the phone head's menu the head's own corner", () => {
    const menus = rules.filter(
      (rule) =>
        rule.selectors.includes(".head .actions") &&
        rule.declarations.has("border-start-end-radius"),
    );

    expect(menus.length).toBeGreaterThan(0);
    expect(
      menus.map((rule) => rule.declarations.get("border-start-end-radius")),
    ).toEqual(menus.map(() => "inherit"));
  });

  it("keeps Show code off every screen but a phone's closed card", () => {
    const shown = rules.filter(
      (rule) =>
        rule.selectors.some((selector) => selector.endsWith(".showCode")) &&
        rule.declarations.get("display") === "inline-flex",
    );

    expect(readDeclarations(rules, ".head .showCode").get("display")).toBe(
      "none",
    );
    expect(shown.map((rule) => rule.media?.includes(ANY_PHONE_WIDTH))).toEqual([
      true,
    ]);
    expect(shown.flatMap((rule) => rule.selectors)).toEqual([
      ".chunk[data-state=collapsed] .head .showCode",
      ":root:has([data-code-pending]) .chunk .head .showCode",
    ]);
  });

  it("hides the code of chunks waiting for the viewport only on a phone", () => {
    const waiting = rules.filter((rule) =>
      rule.selectors.some((selector) => selector.includes(CODE_PENDING)),
    );
    const bodies = waiting.filter((rule) =>
      rule.selectors.includes(`:root:has(${CODE_PENDING}) .chunk .body`),
    );

    expect(waiting.length).toBeGreaterThan(0);
    expect(
      waiting.every((rule) => rule.media?.includes(ANY_PHONE_WIDTH) === true),
    ).toBe(true);
    expect(bodies.map((rule) => rule.declarations.get("display"))).toEqual([
      "none",
    ]);
  });

  it("shows a waiting large chunk's notice wide and its code on a phone", () => {
    const bodies = rules.filter((rule) =>
      rule.selectors.includes(`${AWAITS_VIEWPORT} .body`),
    );
    const notices = rules.filter((rule) =>
      rule.selectors.includes(`${AWAITS_VIEWPORT} .notice`),
    );

    expect(bodies.map((rule) => rule.declarations.get("display"))).toEqual([
      "none",
      "block",
    ]);
    expect(
      bodies.map((rule) => rule.media?.includes(ANY_PHONE_WIDTH) === true),
    ).toEqual([false, true]);
    expect(notices.map((rule) => rule.declarations.get("display"))).toEqual([
      "none",
    ]);
    expect(
      notices.every((rule) => rule.media?.includes(ANY_PHONE_WIDTH) === true),
    ).toBe(true);
  });

  it("draws a waiting card's caret as the icon draws a closed card's", () => {
    const closedCaret = iconRules
      .find((rule) =>
        rule.selectors.some((selector) => selector.includes(CLOSED_CARET_TURN)),
      )
      ?.declarations.get("transform");
    const pendingCarets = rules.filter((rule) =>
      rule.selectors.includes(`:root:has(${CODE_PENDING}) .chunk .twist svg`),
    );
    const largeCarets = rules.filter((rule) =>
      rule.selectors.includes(`${AWAITS_VIEWPORT} .twist svg`),
    );

    expect(closedCaret).toBeDefined();
    expect(
      pendingCarets.map((rule) => rule.declarations.get("transform")),
    ).toEqual([closedCaret]);
    expect(
      largeCarets.map((rule) => rule.declarations.get("transform")),
    ).toEqual([closedCaret, "none"]);
    expect(
      largeCarets.map((rule) => rule.media?.includes(ANY_PHONE_WIDTH) === true),
    ).toEqual([false, true]);
  });

  it("clips the Viewed box's touch area to its own phone row", () => {
    const viewed = readDeclarations(rules, ".reviewToggle", PHONE_MEDIA);

    expect(viewed.get("overflow-y")).toBe("clip");
  });

  it("gives the menu exactly the strip clipped from the Viewed target", () => {
    const head = readDeclarations(rules, ".head", PHONE_MEDIA);
    const menu = readDeclarations(rules, ".head .actions", PHONE_MEDIA);
    const viewed = readDeclarations(rules, ".reviewToggle", PHONE_MEDIA);

    expect(head.get("--menu-edge")).toBe("var(--space-1)");
    expect(menu.get("block-size")).toBe("calc(100% + var(--menu-edge))");
    expect(viewed.get("clip-path")).toBe("inset(var(--menu-edge) -100vmax 0)");
  });

  it("undoes the portrait rows' clip and end inset on a landscape phone", () => {
    const landscape = rules.filter(
      (rule) => rule.media?.includes(LANDSCAPE_QUERY) === true,
    );
    const readLandscape = (selector: string, property: string) =>
      landscape
        .filter((rule) => rule.selectors.includes(selector))
        .map((rule) => rule.declarations.get(property))
        .find((value) => value !== undefined);

    expect(readLandscape(".reviewToggle", "overflow-y")).toBe("visible");
    expect(readLandscape(".reviewToggle", "clip-path")).toBe("none");
    expect(readLandscape(".head .actions", "justify-items")).toBe("center");
    expect(readLandscape(".head .actions", "padding-inline-end")).toBe("0");
  });

  it("ends both phone rows at one inset", () => {
    const menu = readDeclarations(rules, ".head .actions", PHONE_MEDIA);
    const viewed = readDeclarations(rules, ".reviewToggle", PHONE_MEDIA);

    expect(menu.get("justify-items")).toBe("end");
    expect(menu.get("padding-inline-end")).toBe("var(--space-3-5)");
    expect(viewed.get("justify-self")).toBe("end");
    expect(viewed.get("padding-inline-end")).toBe("var(--space-4)");
  });

  it("sizes the head and the diff line cover from one head height", () => {
    const sized = rules.filter(
      (rule) =>
        rule.selectors.includes(".head") &&
        (rule.declarations.has("block-size") ||
          rule.declarations.has("min-block-size")),
    );
    const sizes = sized.map(
      (rule) =>
        rule.declarations.get("block-size") ??
        rule.declarations.get("min-block-size"),
    );
    const heights = rules.filter(
      (rule) =>
        rule.selectors.includes(".chunk") &&
        rule.declarations.has("--chunk-head-h"),
    );

    expect(sizes).toEqual(sized.map(() => "var(--chunk-head-h)"));
    expect(heights.length).toBe(sized.length);
    expect(readDeclarations(rules, ".chunk").get("--diff-line-cover")).toBe(
      "calc(var(--chunk-head-h) + var(--space-4))",
    );
  });

  it("leaves the menu's press and hover transitions to IconButton", () => {
    const restyled = rules.filter((rule) =>
      rule.selectors.some((selector) => selector.endsWith(".actions")),
    );

    expect(restyled.some((rule) => rule.declarations.has("transition"))).toBe(
      false,
    );
  });

  it("eases the head's top corners on the base motion", () => {
    const moving = readDeclarations(rules, ".head[data-motion=on]");

    expect(moving.get("transition")).toBe(
      TOP_RADII.map((property) => `${property} ${MOTION}`).join(", "),
    );
  });

  it("holds the head still until its first reading has painted", () => {
    expect(readDeclarations(rules, ".head").has("transition")).toBe(false);
  });

  it("squares the head instantly under reduced motion", () => {
    const reduced = readDeclarations(
      rules,
      ".head[data-motion=on]",
      REDUCED_MOTION,
    );

    expect(reduced.get("transition")).toBe("none");
  });
});
