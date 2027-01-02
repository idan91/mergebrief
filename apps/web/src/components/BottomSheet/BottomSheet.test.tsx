// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { moveFocusOnDuringSheetExit } from "@web/test/sheets";
import { stubExitTransition } from "@web/test/transitions";

import { Button } from "../Button";
import { SHEET_DRAG_PROPERTY } from "./consts";
import { BottomSheet } from "./index";
import { BottomSheetHeights } from "./types";
import { hasReaderFocusedElsewhere } from "./utils";

const EXIT_MS = 120;
const SHEET_HEIGHT_PX = 400;
const PRESS_Y = 300;
const POINTER_ID = 1;

function renderSheet(close = vi.fn(), runFirst = vi.fn()) {
  render(
    <BottomSheet
      close={close}
      closeLabel="Close"
      initialFocusSelector="[data-first]"
      label="Filters"
    >
      <Button data-first onClick={runFirst}>
        First
      </Button>
    </BottomSheet>,
  );
  return close;
}

/** What Enter does in a browser: it activates whatever holds focus. */
function pressEnterOnFocus(): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement) {
    fireEvent.click(focused);
  }
}

/** Presses the handle and moves the pointer `offsetPx` down; up is negative. */
function dragHandle(handle: HTMLElement, offsetPx: number): void {
  vi.spyOn(screen.getByRole("dialog"), "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 0, SHEET_HEIGHT_PX),
  );
  fireEvent.pointerDown(handle, { pointerId: POINTER_ID, clientY: PRESS_Y });
  fireEvent.pointerMove(handle, {
    pointerId: POINTER_ID,
    clientY: PRESS_Y + offsetPx,
  });
}

function releaseHandle(handle: HTMLElement, offsetPx: number): void {
  fireEvent.pointerUp(handle, {
    pointerId: POINTER_ID,
    clientY: PRESS_Y + offsetPx,
  });
}

describe("BottomSheet", () => {
  afterEach(cleanup);

  it("is a labelled modal dialog with focus on the requested control", () => {
    renderSheet();

    const dialog = screen.getByRole("dialog", { name: "Filters" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "First" }),
    );
  });

  it("closes from Escape and from the scrim", () => {
    const close = renderSheet();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(close).toHaveBeenCalledTimes(2);
  });

  it("opens at half height and the handle toggles it", () => {
    renderSheet();
    const dialog = screen.getByRole("dialog");
    expect(dialog.dataset["height"]).toBe(BottomSheetHeights.HALF);

    fireEvent.click(screen.getByRole("button", { name: /full height/i }));

    expect(dialog.dataset["height"]).toBe(BottomSheetHeights.FULL);
  });

  it("holds the close until its exit has played, and closes once", () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const exitStyle = stubExitTransition(EXIT_MS, '[data-state="closing"]');
    onTestFinished(() => exitStyle.remove());
    const close = renderSheet();
    const dialog = screen.getByRole("dialog");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(dialog.dataset["state"]).toBe("closing");
    expect(close).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("puts its actions out of reach while the exit plays", () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const exitStyle = stubExitTransition(EXIT_MS, '[data-state="closing"]');
    onTestFinished(() => exitStyle.remove());
    const opener = document.createElement("button");
    document.body.append(opener);
    onTestFinished(() => opener.remove());
    const runFirst = vi.fn();
    const close = vi.fn();
    close.mockImplementation(() => {
      opener.focus();
    });
    renderSheet(close, runFirst);
    const dialog = screen.getByRole("dialog");
    const scrim = screen.getByRole("button", { name: "Close" });
    const first = screen.getByRole("button", { name: "First" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(dialog, { key: "Escape" });
    pressEnterOnFocus();

    expect(runFirst).not.toHaveBeenCalled();
    expect(dialog.hasAttribute("inert")).toBe(true);
    expect(scrim.hasAttribute("inert")).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(false);
    expect(close).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });

  it("tells its close that a reader moved focus on while it left", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    onTestFinished(() => opener.remove());
    const close = vi.fn(() => {
      if (!hasReaderFocusedElsewhere()) {
        opener.focus();
      }
    });
    renderSheet(close);
    const dialog = screen.getByRole("dialog");
    const blurred = vi.fn();

    const control = moveFocusOnDuringSheetExit(
      () => fireEvent.keyDown(dialog, { key: "Escape" }),
      blurred,
    );

    expect(close).toHaveBeenCalledTimes(1);
    expect(blurred).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(control);
  });

  it("stops trapping Tab once it is leaving", () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const exitStyle = stubExitTransition(EXIT_MS, '[data-state="closing"]');
    onTestFinished(() => exitStyle.remove());
    renderSheet();
    const dialog = screen.getByRole("dialog");

    fireEvent.keyDown(dialog, { key: "Escape" });
    const tabPassed = fireEvent.keyDown(dialog, { key: "Tab" });

    expect(tabPassed).toBe(true);
  });

  it("follows a drag on the handle and closes when pulled far down", () => {
    const close = renderSheet();
    const dialog = screen.getByRole("dialog");
    const handle = screen.getByRole("button", { name: /full height/i });
    const pulledPx = SHEET_HEIGHT_PX / 2;

    dragHandle(handle, pulledPx);
    expect(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY)).toBe(
      `${String(pulledPx)}px`,
    );
    expect(dialog.hasAttribute("data-dragging")).toBe(true);

    releaseHandle(handle, pulledPx);
    expect(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY)).toBe("");
    expect(dialog.hasAttribute("data-dragging")).toBe(false);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("stops following a drag once Escape sends it away", () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const exitStyle = stubExitTransition(EXIT_MS, '[data-state="closing"]');
    onTestFinished(() => exitStyle.remove());
    renderSheet();
    const dialog = screen.getByRole("dialog");
    const handle = screen.getByRole("button", { name: /full height/i });
    dragHandle(handle, SHEET_HEIGHT_PX / 8);
    expect(dialog.hasAttribute("data-dragging")).toBe(true);

    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(dialog.dataset["state"]).toBe("closing");
    expect(dialog.hasAttribute("data-dragging")).toBe(false);
  });

  it("keeps a released sheet under the finger until it may settle", () => {
    renderSheet();
    const dialog = screen.getByRole("dialog");
    const handle = screen.getByRole("button", { name: /full height/i });
    const pulledPx = SHEET_HEIGHT_PX / 8;
    dragHandle(handle, pulledPx);
    const offsetsAtMeasure: string[] = [];
    vi.spyOn(dialog, "getBoundingClientRect").mockImplementation(() => {
      offsetsAtMeasure.push(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY));
      return new DOMRect(0, 0, 0, SHEET_HEIGHT_PX);
    });
    const draggingAtClear: boolean[] = [];
    const clearProperty = dialog.style.removeProperty.bind(dialog.style);
    vi.spyOn(dialog.style, "removeProperty").mockImplementation((property) => {
      draggingAtClear.push(dialog.hasAttribute("data-dragging"));
      return clearProperty(property);
    });

    releaseHandle(handle, pulledPx);

    expect(offsetsAtMeasure).toEqual([`${String(pulledPx)}px`]);
    expect(draggingAtClear).toEqual([false]);
    expect(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY)).toBe("");
  });

  it("rises to full height on an upward drag, whose click changes nothing", () => {
    const close = renderSheet();
    const dialog = screen.getByRole("dialog");
    const handle = screen.getByRole("button", { name: /full height/i });
    const pushedPx = -SHEET_HEIGHT_PX / 4;

    dragHandle(handle, pushedPx);
    expect(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY)).toBe("0px");
    releaseHandle(handle, pushedPx);
    fireEvent.click(handle, { detail: 1 });

    expect(dialog.dataset["height"]).toBe(BottomSheetHeights.FULL);
    expect(close).not.toHaveBeenCalled();
  });

  it("clears the offset of a drag cancelled before it was drawn", () => {
    const close = renderSheet();
    const dialog = screen.getByRole("dialog");
    const handle = screen.getByRole("button", { name: /full height/i });

    act(() => {
      dragHandle(handle, SHEET_HEIGHT_PX / 8);
      fireEvent.pointerCancel(handle, { pointerId: POINTER_ID });
    });

    expect(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY)).toBe("");
    expect(dialog.hasAttribute("data-dragging")).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it("clears the offset of a drag released before it was drawn", () => {
    renderSheet();
    const dialog = screen.getByRole("dialog");
    const handle = screen.getByRole("button", { name: /full height/i });
    const pulledPx = SHEET_HEIGHT_PX / 8;

    act(() => {
      dragHandle(handle, pulledPx);
      releaseHandle(handle, pulledPx);
    });

    expect(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY)).toBe("");
    expect(dialog.hasAttribute("data-dragging")).toBe(false);
  });

  it("drops a cancelled drag where the sheet was", () => {
    const close = renderSheet();
    const dialog = screen.getByRole("dialog");
    const handle = screen.getByRole("button", { name: /full height/i });

    dragHandle(handle, SHEET_HEIGHT_PX / 2);
    fireEvent.pointerCancel(handle, { pointerId: POINTER_ID });

    expect(dialog.style.getPropertyValue(SHEET_DRAG_PROPERTY)).toBe("");
    expect(dialog.dataset["height"]).toBe(BottomSheetHeights.HALF);
    expect(close).not.toHaveBeenCalled();
  });
});
