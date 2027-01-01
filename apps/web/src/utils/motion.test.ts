// @vitest-environment jsdom
import { describe, expect, it, onTestFinished } from "vitest";

import { readTransitionMs } from "./motion";

function makeStyledElement(style: string): HTMLElement {
  const element = document.createElement("div");
  element.setAttribute("style", style);
  document.body.append(element);
  onTestFinished(() => element.remove());
  return element;
}

describe("readTransitionMs", () => {
  it("reads nothing from an element that does not transition", () => {
    expect(readTransitionMs(makeStyledElement(""))).toBe(0);
  });

  it("adds the longest delay to the longest duration", () => {
    const element = makeStyledElement(
      "transition-duration: 0.12s, 0.18s; transition-delay: 0s, 0.05s",
    );

    expect(readTransitionMs(element)).toBeCloseTo(230);
  });
});
