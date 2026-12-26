// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "@web/components/Button";
import { DOUBLE_CLICK_MS, DOUBLE_CLICK_REACH_PX } from "./consts";
import {
  useSecondClickGuard,
  type SecondClickGuard,
} from "./useSecondClickGuard";

const SPOT = { clientX: 100, clientY: 100 };
const onRowClick = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  onRowClick.mockReset();
});

function renderGuard(): SecondClickGuard {
  let guard: SecondClickGuard | undefined;
  function List() {
    guard = useSecondClickGuard();
    return (
      <div
        onClickCapture={guard.stopSecondClick}
        onPointerDownCapture={guard.recordPress}
      >
        <Button onClick={onRowClick}>Row</Button>
      </div>
    );
  }
  render(<List />);
  if (guard === undefined) {
    throw new Error("no guard");
  }
  return guard;
}

function press(spot = SPOT): void {
  const row = screen.getByRole("button");
  fireEvent.pointerDown(row, spot);
  fireEvent.click(row, { ...spot, detail: 1 });
}

describe("useSecondClickGuard", () => {
  it("stops the clicks that follow at once where rows moved", () => {
    const guard = renderGuard();
    press();
    guard.recordRowsMoved();
    vi.advanceTimersByTime(DOUBLE_CLICK_MS / 2);
    press();
    vi.advanceTimersByTime(DOUBLE_CLICK_MS / 2 - 1);
    press();
    expect(onRowClick).toHaveBeenCalledTimes(1);

    // The time counts from the first press, so quick clicks never lock the list.
    vi.advanceTimersByTime(1);
    press();
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it("lets a double click through when no row moved", () => {
    renderGuard();

    press();
    press();

    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it("lets a click elsewhere through", () => {
    const guard = renderGuard();
    press();
    guard.recordRowsMoved();

    press({ clientX: 100, clientY: 101 + DOUBLE_CLICK_REACH_PX });

    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it("lets a keyboard click through right after a stopped one", () => {
    const guard = renderGuard();
    press();
    guard.recordRowsMoved();
    press();

    fireEvent.click(screen.getByRole("button"), { detail: 0 });

    expect(onRowClick).toHaveBeenCalledTimes(2);
  });
});
