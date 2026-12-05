// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
import { readBarSelectors, readForcedInk } from "../test-utils";
import type { SkeletonDiffLane } from "../types";
import { DiffLane } from ".";

afterEach(cleanup);

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const rules = parseCompiledRules(
  compileStylesheet(join(TEST_DIR, "DiffLane.module.scss")),
);

function renderLane(lane: SkeletonDiffLane): HTMLElement | null {
  const { container } = render(<DiffLane lane={lane} />);
  return container.querySelector("div");
}

describe("DiffLane", () => {
  it("draws a hunk header's band with its arrows and its text's width", () => {
    const lane = renderLane({ band: true, arrows: 2, header: 48 });

    expect(lane?.getAttribute("data-variant")).toBe("hunk");
    expect(lane?.getAttribute("data-arrows")).toBe("2");
    expect(lane?.style.getPropertyValue("--skeleton-header")).toBe("48");
  });

  it("draws an expand control's own row with no band", () => {
    const lane = renderLane({ band: false, arrows: 1, header: 0 });

    expect(lane?.getAttribute("data-variant")).toBe("expand");
  });

  it("measures the header's width in the code's own type", () => {
    expect(readDeclarations(rules, ".lane").get("font-family")).toBe(
      "var(--font-mono)",
    );
  });

  it("starts the header at the cell's padding where no arrow is drawn", () => {
    const arrow = readDeclarations(rules, '.lane[data-arrows="0"]::before');
    const header = readDeclarations(rules, '.lane[data-arrows="0"]::after');

    expect(arrow.get("display")).toBe("none");
    expect(header.get("inset-inline-start")).toBe("0.875rem");
  });

  it("draws its bars in the system's grey under forced colours", () => {
    const bars = readBarSelectors(rules);
    const inks = bars.map((bar) => readForcedInk(rules, bar));

    expect(bars).toEqual([".lane::before, .lane::after"]);
    expect(inks).toEqual(["GrayText"]);
  });
});
