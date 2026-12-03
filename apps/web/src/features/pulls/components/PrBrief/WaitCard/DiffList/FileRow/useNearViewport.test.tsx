// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { intersectionObservers } from "@web/test/setup";
import { useNearViewport } from "./useNearViewport";

const MARGIN = "800px 0px";

function NearProbe() {
  const { targetRef, near } = useNearViewport<HTMLDivElement>(MARGIN);
  const reading = near ? "near" : "far";

  return (
    <div data-testid="probe" ref={targetRef}>
      {reading}
    </div>
  );
}

function reportIntersecting(isIntersecting: boolean): void {
  const entry = { isIntersecting };
  act(() => {
    intersectionObservers
      .at(-1)
      ?.callback(
        [entry as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
  });
}

beforeEach(() => {
  intersectionObservers.length = 0;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useNearViewport", () => {
  it("reads far until the target comes within the margin", () => {
    render(<NearProbe />);

    expect(screen.getByTestId("probe").textContent).toBe("far");
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(MARGIN);

    reportIntersecting(true);

    expect(screen.getByTestId("probe").textContent).toBe("near");
  });

  it("stays far on a reading that is not intersecting", () => {
    render(<NearProbe />);

    reportIntersecting(false);

    expect(screen.getByTestId("probe").textContent).toBe("far");
  });

  it("stops watching once near and never turns far again", () => {
    render(<NearProbe />);
    reportIntersecting(true);

    expect(intersectionObservers.at(-1)?.disconnected).toBe(true);

    reportIntersecting(false);

    expect(screen.getByTestId("probe").textContent).toBe("near");
  });

  it("stops watching when its target leaves", () => {
    const view = render(<NearProbe />);

    view.unmount();

    expect(intersectionObservers.at(-1)?.disconnected).toBe(true);
  });

  it("reads near from the start with no IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<NearProbe />);

    expect(screen.getByTestId("probe").textContent).toBe("near");
  });
});
