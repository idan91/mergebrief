// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  easeTimedScroll,
  startTimedScroll,
  stopTimedScroll,
} from "./timed-scroll";

const FRAME_MS = 16;
const DURATION_MS = 160;

const nativeScrollTo = window.scrollTo;
const scrollTo = vi.fn<(options?: ScrollToOptions) => void>();

function stubScrollY(scrollY: number): void {
  vi.spyOn(window, "scrollY", "get").mockReturnValue(scrollY);
}

function listScrolledTops(): number[] {
  return scrollTo.mock.calls.map(([options]) => options?.top ?? Number.NaN);
}

describe("easeTimedScroll", () => {
  it("starts at nothing and ends on the whole distance", () => {
    expect(easeTimedScroll(0)).toBe(0);
    expect(easeTimedScroll(1)).toBe(1);
    expect(easeTimedScroll(-0.2)).toBe(0);
    expect(easeTimedScroll(1.4)).toBe(1);
  });

  it("covers most of the distance early, then eases in", () => {
    expect(easeTimedScroll(0.1)).toBeCloseTo(0.4, 1);
    expect(easeTimedScroll(0.5)).toBeGreaterThan(0.9);
  });

  it("never moves backwards", () => {
    const shares = Array.from({ length: 21 }, (_, index) =>
      easeTimedScroll(index / 20),
    );

    expect(shares).toEqual(shares.toSorted((left, right) => left - right));
  });
});

describe("startTimedScroll", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    scrollTo.mockClear();
    window.scrollTo = scrollTo;
  });

  afterEach(() => {
    stopTimedScroll();
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.scrollTo = nativeScrollTo;
  });

  it("moves the page each frame and lands on the target when its time is up", () => {
    stubScrollY(1000);

    startTimedScroll(1800, DURATION_MS);
    vi.advanceTimersByTime(FRAME_MS);
    const [first] = listScrolledTops();
    vi.advanceTimersByTime(DURATION_MS);

    expect(first).toBeGreaterThan(1000);
    expect(first).toBeLessThan(1800);
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 1800,
      behavior: "instant",
    });
  });

  it("stops writing the scroll position once it has landed", () => {
    stubScrollY(0);

    startTimedScroll(400, DURATION_MS);
    vi.advanceTimersByTime(DURATION_MS + FRAME_MS);
    const landed = scrollTo.mock.calls.length;
    vi.advanceTimersByTime(DURATION_MS);

    expect(scrollTo.mock.calls.length).toBe(landed);
  });

  it("scrolls up as well as down", () => {
    stubScrollY(900);

    startTimedScroll(100, DURATION_MS);
    vi.advanceTimersByTime(DURATION_MS + FRAME_MS);

    expect(listScrolledTops().at(-1)).toBe(100);
  });

  it("hands over to a second scroll from wherever the first got to", () => {
    stubScrollY(0);
    startTimedScroll(1000, DURATION_MS);
    vi.advanceTimersByTime(FRAME_MS * 3);
    const reached = listScrolledTops().at(-1) ?? Number.NaN;
    stubScrollY(reached);

    startTimedScroll(2000, DURATION_MS);
    vi.advanceTimersByTime(FRAME_MS);
    const next = listScrolledTops().at(-1) ?? Number.NaN;
    vi.advanceTimersByTime(DURATION_MS);

    expect(next).toBeGreaterThan(reached);
    expect(listScrolledTops().at(-1)).toBe(2000);
    expect(listScrolledTops()).not.toContain(1000);
  });

  it("leaves the page where it is once stopped", () => {
    stubScrollY(0);
    startTimedScroll(1000, DURATION_MS);
    vi.advanceTimersByTime(FRAME_MS);
    const moved = scrollTo.mock.calls.length;

    stopTimedScroll();
    vi.advanceTimersByTime(DURATION_MS);

    expect(scrollTo.mock.calls.length).toBe(moved);
  });

  it("stops where it is once the reader moves the page themselves", () => {
    stubScrollY(0);
    startTimedScroll(1000, DURATION_MS);
    vi.advanceTimersByTime(FRAME_MS);
    const moved = scrollTo.mock.calls.length;

    window.dispatchEvent(new Event("wheel"));
    vi.advanceTimersByTime(DURATION_MS);

    expect(scrollTo.mock.calls.length).toBe(moved);
  });

  it("runs on to its target through a key that moves nothing", () => {
    stubScrollY(0);
    startTimedScroll(1000, DURATION_MS);
    vi.advanceTimersByTime(FRAME_MS);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    vi.advanceTimersByTime(DURATION_MS);

    expect(listScrolledTops().at(-1)).toBe(1000);
  });
});
