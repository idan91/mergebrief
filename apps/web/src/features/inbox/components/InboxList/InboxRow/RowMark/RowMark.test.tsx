// @vitest-environment jsdom
import {
  act,
  fireEvent,
  cleanup,
  render,
  screen,
} from "@testing-library/react";
import { InboxReviewStates } from "types/inbox";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CALLOUT_HOVER_DELAY_MS } from "@web/components/Callout/consts";
import { startColdCalloutTimers } from "@web/test/callouts";
import { UnknownValues } from "@web/utils/open-enum/types";

import { RowMark } from ".";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("RowMark", () => {
  it("draws the review state's mark", () => {
    render(<RowMark reviewState={InboxReviewStates.UPDATED} />);
    const mark = screen.getByTestId("inbox-row-mark");

    expect(mark.getAttribute("data-review")).toBe(InboxReviewStates.UPDATED);
    expect(mark.childElementCount).toBe(1);
  });

  it("marks the viewer's own pull request as theirs", () => {
    render(<RowMark reviewState={undefined} />);

    expect(
      screen.getByTestId("inbox-row-mark").getAttribute("data-review"),
    ).toBe("yours");
  });

  it("draws no mark for an unknown review state", () => {
    render(<RowMark reviewState={UnknownValues.UNKNOWN} />);
    const mark = screen.getByTestId("inbox-row-mark");

    expect(mark.getAttribute("data-review")).toBe(UnknownValues.UNKNOWN);
    expect(mark.childElementCount).toBe(0);
  });
});

function restPointer(target: HTMLElement): void {
  fireEvent.pointerEnter(target);
  act(() => {
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
  });
}

function focusByKeyboard(input: HTMLElement): void {
  vi.spyOn(input, "matches").mockImplementation(
    (selector) => selector === ":focus-visible",
  );
  fireEvent.focus(input);
}

describe("RowMark interaction", () => {
  it("names the row state once the pointer rests on the mark", () => {
    startColdCalloutTimers();
    render(<RowMark reviewState={InboxReviewStates.UPDATED} />);

    fireEvent.pointerEnter(screen.getByRole("button"));
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(screen.getByRole("tooltip").textContent).toBe(
      "Updated since your review",
    );
  });

  it("names the viewer's own pull request in the callout", () => {
    startColdCalloutTimers();
    render(<RowMark reviewState={undefined} />);

    restPointer(screen.getByRole("button"));

    expect(screen.getByRole("tooltip").textContent).toBe(
      "Yours: you opened this pull request",
    );
  });

  it("closes the callout when the pointer leaves the mark", () => {
    startColdCalloutTimers();
    render(<RowMark reviewState={InboxReviewStates.UPDATED} />);
    const target = screen.getByRole("button");
    restPointer(target);
    expect(screen.getByRole("tooltip")).toBeTruthy();

    fireEvent.mouseLeave(target);
    act(() => {
      vi.runAllTimers();
    });

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens nothing for a pointer passing over before the delay", () => {
    startColdCalloutTimers();
    render(<RowMark reviewState={InboxReviewStates.UPDATED} />);
    const target = screen.getByRole("button");

    fireEvent.pointerEnter(target);
    fireEvent.pointerLeave(target);
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("waits for a tap before opening on touch", () => {
    startColdCalloutTimers();
    render(<RowMark reviewState={InboxReviewStates.UPDATED} />);

    fireEvent.pointerEnter(screen.getByRole("button"), {
      pointerType: "touch",
    });
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps a tapped mark open through a synthetic mouse leave until blur", () => {
    startColdCalloutTimers();
    render(<RowMark reviewState={InboxReviewStates.NEW} />);
    const mark = screen.getByRole("button");

    fireEvent.click(mark);
    fireEvent.mouseLeave(mark);
    act(() => {
      vi.runAllTimers();
    });

    expect(screen.getByRole("tooltip").textContent).toBe("New");
    act(() => mark.blur());
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("names the row state at once on keyboard focus and closes on blur", () => {
    render(<RowMark reviewState={InboxReviewStates.NEW} />);
    const button = screen.getByRole("button");

    focusByKeyboard(button);
    expect(screen.getByRole("tooltip").textContent).toBe("New");

    fireEvent.blur(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
