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
  it("takes its width from its caller", () => {
    const shape = renderShape(<Rectangle width="40%" />);

    expect(shape?.style.getPropertyValue("--rectangle-width")).toBe("40%");
  });

  it("keeps its caller's class beside its own", () => {
    const shape = renderShape(<Rectangle className="wide" />);

    expect(shape?.classList.contains("wide")).toBe(true);
    expect(shape?.classList).toHaveLength(2);
  });

  it("fills its room when its caller names no width", () => {
    expect(resting.get("inline-size")).toBe("var(--rectangle-width, 100%)");
  });
});
