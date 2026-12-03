// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { usePinned } from "./usePinned";

type ObserverCallback = (entries: IntersectionObserverEntry[]) => void;

interface ObserverStub {
  readonly disconnect: ReturnType<typeof vi.fn>;
  /** Delivers one reading of the sentinel, as the browser would. */
  readonly report: (isIntersecting: boolean, top: number) => void;
}

function stubIntersectionObserver(): ObserverStub {
  const disconnect = vi.fn();
  let deliver: ObserverCallback = () => undefined;
  class StubObserver {
    constructor(callback: ObserverCallback) {
      deliver = callback;
    }
    observe(): void {}
    disconnect = disconnect;
  }
  vi.stubGlobal("IntersectionObserver", StubObserver);

  return {
    disconnect,
    report: (isIntersecting, top) => {
      const entry = { isIntersecting, boundingClientRect: { top } };
      act(() => {
        deliver([entry as IntersectionObserverEntry]);
      });
    },
  };
}

interface PinnedProbeProps {
  hasSentinel?: boolean;
}

function PinnedProbe({ hasSentinel = true }: PinnedProbeProps) {
  const { sentinelRef, pinned } = usePinned();
  const reading = pinned ? "pinned" : "resting";

  return (
    <div data-testid="probe">
      {hasSentinel && <div ref={sentinelRef} />}
      {reading}
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("usePinned", () => {
  it("rests until the sentinel leaves through the top edge", () => {
    const observer = stubIntersectionObserver();
    render(<PinnedProbe />);

    expect(screen.getByTestId("probe").textContent).toBe("resting");

    observer.report(false, -1);

    expect(screen.getByTestId("probe").textContent).toBe("pinned");
  });

  it("rests again once the sentinel is back on screen", () => {
    const observer = stubIntersectionObserver();
    render(<PinnedProbe />);
    observer.report(false, -1);

    observer.report(true, 12);

    expect(screen.getByTestId("probe").textContent).toBe("resting");
  });

  it("stays resting while the sentinel is still below the fold", () => {
    const observer = stubIntersectionObserver();
    render(<PinnedProbe />);

    observer.report(false, 900);

    expect(screen.getByTestId("probe").textContent).toBe("resting");
  });

  it("stops observing when its component leaves", () => {
    const observer = stubIntersectionObserver();
    const view = render(<PinnedProbe />);

    view.unmount();

    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("reads a sentinel that mounts after its component", () => {
    const observer = stubIntersectionObserver();
    const view = render(<PinnedProbe hasSentinel={false} />);
    view.rerender(<PinnedProbe />);

    observer.report(false, -1);

    expect(screen.getByTestId("probe").textContent).toBe("pinned");
  });

  it("rests and stops observing once its sentinel leaves", () => {
    const observer = stubIntersectionObserver();
    const view = render(<PinnedProbe />);
    observer.report(false, -1);

    view.rerender(<PinnedProbe hasSentinel={false} />);

    expect(screen.getByTestId("probe").textContent).toBe("resting");
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("rests where the browser has no IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<PinnedProbe />);

    expect(screen.getByTestId("probe").textContent).toBe("resting");
  });
});
