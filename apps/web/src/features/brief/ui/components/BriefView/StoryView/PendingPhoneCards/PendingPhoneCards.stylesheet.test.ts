import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./PendingPhoneCards.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(STYLESHEET));
const ANY_PHONE_WIDTH = "(width <= 880px)";
const SERVER_TRACKS = "[data-story-chunks]:has(> .pending) > [aria-hidden]";

describe("PendingPhoneCards stylesheet", () => {
  it("keeps the phone's cards off a wide screen", () => {
    expect(readDeclarations(rules, ".pending").get("display")).toBe("none");
  });

  it("shows the cards and hides the server's tracks only on a phone", () => {
    const shown = rules.filter(
      (rule) =>
        rule.selectors.includes(".pending") &&
        rule.declarations.get("display") === "block",
    );
    const hidden = rules.filter((rule) =>
      rule.selectors.includes(SERVER_TRACKS),
    );

    expect(shown.map((rule) => rule.media?.includes(ANY_PHONE_WIDTH))).toEqual([
      true,
    ]);
    expect(hidden.map((rule) => rule.media?.includes(ANY_PHONE_WIDTH))).toEqual(
      [true],
    );
    expect(hidden.map((rule) => rule.declarations.get("display"))).toEqual([
      "none",
    ]);
  });

  it("sizes the track upright and sideways from its own heights", () => {
    const tracks = rules.filter((rule) => rule.selectors.includes(".track"));

    expect(tracks.map((rule) => rule.declarations.get("block-size"))).toEqual([
      "var(--pending-track)",
      "var(--pending-track-landscape)",
    ]);
  });
});
