// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { holdReadingPosition } from "./utils";

const HEIGHT_PX = 270;
const GAP_PX = 24;

function makeSection(top: number): HTMLElement {
  const section = document.createElement("section");
  section.style.marginBlockStart = `${String(GAP_PX)}px`;
  document.body.append(section);
  vi.spyOn(section, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, top, 0, HEIGHT_PX),
  );
  return section;
}

function stubScroll(anchorsScroll: boolean) {
  vi.stubGlobal("CSS", { supports: () => anchorsScroll });
  return vi.spyOn(window, "scrollBy").mockImplementation(() => {});
}

describe("holdReadingPosition", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("moves with a section that lands above the viewport", () => {
    const scrollBy = stubScroll(false);

    holdReadingPosition(makeSection(-1800));

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
      top: HEIGHT_PX + GAP_PX,
      behavior: "instant",
    });
  });

  it("leaves a reader at the top where they are", () => {
    const scrollBy = stubScroll(false);

    holdReadingPosition(makeSection(190));

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("leaves the move to a browser that anchors scrolling", () => {
    const scrollBy = stubScroll(true);

    holdReadingPosition(makeSection(-1800));

    expect(scrollBy).not.toHaveBeenCalled();
  });
});
