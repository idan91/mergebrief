// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
import { Rectangle } from ".";

afterEach(cleanup);

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const file = join(TEST_DIR, "Rectangle.module.scss");
const rules = parseCompiledRules(compileStylesheet(file));
const resting = readDeclarations(rules, ":where(.rectangle)");

function renderShape(rectangle: ReactElement): HTMLSpanElement | null {
  const { container } = render(rectangle);
  return container.querySelector("span");
}

describe("Rectangle", () => {
  it("takes its width from its caller and names no height", () => {
    const shape = renderShape(<Rectangle width="40%" />);

    expect(shape?.style.getPropertyValue("--rectangle-width")).toBe("40%");
    expect(shape?.style.getPropertyValue("--rectangle-height")).toBe("");
  });

  it("takes its height from its caller", () => {
    const shape = renderShape(<Rectangle height="2rem" />);

    expect(shape?.style.getPropertyValue("--rectangle-height")).toBe("2rem");
  });

  it("keeps its caller's class beside its own", () => {
    const shape = renderShape(<Rectangle className="wide" />);

    expect(shape?.classList.contains("wide")).toBe(true);
    expect(shape?.classList).toHaveLength(2);
  });

  it("fills its room at a bar's height when its caller names no size", () => {
    expect(resting.get("inline-size")).toBe("var(--rectangle-width, 100%)");
    expect(resting.get("block-size")).toBe("var(--rectangle-height, 8px)");
    expect(resting.get("border-radius")).toBe("var(--radius-xs)");
  });

  it("takes stronger ink where the shine passes", () => {
    const shining = readDeclarations(
      rules,
      "[data-layer=shine] :where(.rectangle)",
    );

    expect(resting.get("background")).toBe(
      "color-mix(in srgb, var(--color-text-1) 7%, transparent)",
    );
    expect(shining.get("background")).toBe(
      "color-mix(in srgb, var(--color-text-1) 15%, transparent)",
    );
  });
});
