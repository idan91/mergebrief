// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { compileScss } from "@web/test/compiled-css";
import { SPLIT_MIN_WIDTH_PX, useSplitWidth } from "./useSplitWidth";

type ResizeCallback = (entries: { contentRect: { width: number } }[]) => void;

let observe: ResizeCallback | undefined;

class StubResizeObserver {
  constructor(callback: ResizeCallback) {
    observe = callback;
  }
  observe(): void {}
  disconnect(): void {}
}

interface ProbeProps {
  withDiff?: boolean;
  measuresOnAttach?: boolean;
}

function Probe({ withDiff = true, measuresOnAttach = false }: ProbeProps) {
  const splitWidth = useSplitWidth(true, { measuresOnAttach });
  if (!withDiff) {
    return <output>{splitWidth.wideEnough ? "wide" : "narrow"}</output>;
  }
  return (
    <div ref={splitWidth.attachWrapper}>
      <output>{splitWidth.wideEnough ? "wide" : "narrow"}</output>
    </div>
  );
}

function stubWrapperWidth(width: number): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ width }),
  );
}

afterEach(() => {
  cleanup();
  observe = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useSplitWidth", () => {
  it("reads wide before any measurement", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    render(<Probe />);

    expect(screen.getByRole("status").textContent).toBe("wide");
  });

  it("leaves a narrow wrapper reading wide until its first resize", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    stubWrapperWidth(SPLIT_MIN_WIDTH_PX - 1);
    render(<Probe />);

    expect(screen.getByRole("status").textContent).toBe("wide");
  });

  it("reads a narrow wrapper as it attaches when asked to", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    stubWrapperWidth(SPLIT_MIN_WIDTH_PX - 1);
    render(<Probe measuresOnAttach />);

    expect(screen.getByRole("status").textContent).toBe("narrow");
  });

  it("reads a wrapper half a pixel under the minimum as narrow", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    stubWrapperWidth(SPLIT_MIN_WIDTH_PX - 0.5);
    render(<Probe measuresOnAttach />);

    expect(screen.getByRole("status").textContent).toBe("narrow");
  });

  it("ignores a hidden wrapper that measures zero as it attaches", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    stubWrapperWidth(0);
    render(<Probe measuresOnAttach />);

    expect(screen.getByRole("status").textContent).toBe("wide");
  });

  it("reads narrow once the wrapper measures under the minimum width", () => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    render(<Probe />);

    act(() => {
      observe?.([{ contentRect: { width: SPLIT_MIN_WIDTH_PX - 1 } }]);
      vi.runAllTimers();
    });

    expect(screen.getByRole("status").textContent).toBe("narrow");
  });

  it("reads wide at exactly the minimum width", () => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    render(<Probe />);

    act(() => {
      observe?.([{ contentRect: { width: SPLIT_MIN_WIDTH_PX } }]);
      vi.runAllTimers();
    });

    expect(screen.getByRole("status").textContent).toBe("wide");
  });

  it("ignores a hidden wrapper that measures zero", () => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    render(<Probe />);

    act(() => {
      observe?.([{ contentRect: { width: 0 } }]);
      vi.runAllTimers();
    });

    expect(screen.getByRole("status").textContent).toBe("wide");
  });

  it("arms once the wrapper attaches after a late diff", () => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    const view = render(<Probe withDiff={false} />);

    expect(observe).toBeUndefined();
    view.rerender(<Probe withDiff />);
    act(() => {
      observe?.([{ contentRect: { width: SPLIT_MIN_WIDTH_PX - 1 } }]);
      vi.runAllTimers();
    });

    expect(screen.getByRole("status").textContent).toBe("narrow");
  });

  // A skeleton row reads the floor in a container query, and nothing else
  // in the toolchain compares the two.
  it("keeps the narrowest split list equal in SCSS and TS", () => {
    const css = compileScss(
      '@use "layout";\na { width: layout.$story-diff-floor; }',
    );
    const floor = /width:\s*(\d+)px/.exec(css)?.[1];

    expect(Number(floor)).toBe(SPLIT_MIN_WIDTH_PX);
  });
});
