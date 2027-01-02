// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { usePublishedHeight } from "./usePublishedHeight";

const NAME = "--pill-h";

function readPublished(): string {
  return document.documentElement.style.getPropertyValue(NAME);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("usePublishedHeight", () => {
  it("publishes only while active, and zero again on unmount", () => {
    const element = document.createElement("div");
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 300, 44.5),
    );
    const ref = { current: element };
    const { rerender, unmount } = renderHook(
      ({ active }) => usePublishedHeight(ref, NAME, active),
      { initialProps: { active: false } },
    );
    expect(readPublished()).toBe("0px");

    rerender({ active: true });
    expect(readPublished()).toBe("44.5px");

    rerender({ active: false });
    expect(readPublished()).toBe("0px");

    rerender({ active: true });
    unmount();
    expect(readPublished()).toBe("0px");
  });
});
