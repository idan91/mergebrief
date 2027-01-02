// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { PREVIEW_HOVER_DELAY_MS } from "@web/components/Callout/consts";
import {
  CALLOUT_DISMISSALS,
  focusByKeyboard,
  HOVER_INTERRUPTIONS,
  PAGE_SCROLL_DISMISSAL,
  restMouseOn,
  startColdCalloutTimers,
} from "@web/test/callouts";

import { CoreLinesDisclosure } from ".";

function renderDisclosure() {
  return render(
    <CoreLinesDisclosure
      allAdded={412}
      allDeleted={96}
      coreAdded={318}
      coreDeleted={54}
    >
      Core lines
    </CoreLinesDisclosure>,
  );
}

describe("CoreLinesDisclosure", () => {
  it("renders a closed focusable trigger named by its visible content", () => {
    renderDisclosure();
    const trigger = screen.getByRole("button", { name: "Core lines" });
    expect(trigger.dataset["state"]).toBe("closed");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("opens on click with both scopes and the derivation caveat", () => {
    renderDisclosure();
    const trigger = screen.getByRole("button", { name: "Core lines" });
    fireEvent.click(trigger);
    expect(trigger.dataset["state"]).toBe("open");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("All lines")).toBeTruthy();
    expect(screen.getByText("+318")).toBeTruthy();
    expect(screen.getByText("−54")).toBeTruthy();
    expect(screen.getByText("+412")).toBeTruthy();
    expect(screen.getByText("−96")).toBeTruthy();
    expect(screen.getByText(/derived from the diff/)).toBeTruthy();
    // The panel describes the trigger while open.
    const panelId = trigger.getAttribute("aria-describedby");
    expect(panelId).toBeTruthy();
  });

  it("previews for a mouse that rests, not one that crosses", () => {
    startColdCalloutTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    renderDisclosure();
    const trigger = screen.getByRole("button", { name: "Core lines" });
    const wrap = trigger.parentElement;
    if (wrap === null) {
      throw new Error("expected wrap");
    }

    fireEvent.pointerEnter(wrap, { pointerType: "mouse" });
    fireEvent.pointerLeave(wrap, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS);
    });
    expect(trigger.dataset["state"]).toBe("closed");

    restMouseOn(wrap);
    expect(trigger.dataset["state"]).toBe("open");
  });

  it("a click that closes it is not undone by the rest still counting", () => {
    startColdCalloutTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    renderDisclosure();
    const trigger = screen.getByRole("button", { name: "Core lines" });

    fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    act(() => {
      vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS);
    });

    expect(trigger.dataset["state"]).toBe("closed");
  });

  it.each([...CALLOUT_DISMISSALS, PAGE_SCROLL_DISMISSAL])(
    "stays closed after %s when an earlier hover runs out",
    (_name, dismiss) => {
      startColdCalloutTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });
      renderDisclosure();
      const trigger = screen.getByRole("button", { name: "Core lines" });

      fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
      focusByKeyboard(trigger);
      expect(trigger.dataset["state"]).toBe("open");
      dismiss(trigger);
      act(() => {
        vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS);
      });

      expect(trigger.dataset["state"]).toBe("closed");
    },
  );

  it.each(HOVER_INTERRUPTIONS)(
    "opens nothing when %s meets a hover still counting",
    (_name, interrupt) => {
      startColdCalloutTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });
      renderDisclosure();
      const trigger = screen.getByRole("button", { name: "Core lines" });

      fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
      interrupt(trigger);
      act(() => {
        vi.advanceTimersByTime(PREVIEW_HOVER_DELAY_MS);
      });

      expect(trigger.dataset["state"]).toBe("closed");
    },
  );

  it("a second activation collapses again", () => {
    renderDisclosure();
    const trigger = screen.getByRole("button", { name: "Core lines" });
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(trigger.dataset["state"]).toBe("closed");
    expect(screen.queryByText(/derived from the diff/)).toBeNull();
  });

  it("Escape dismisses and the key never reaches page-level handlers", () => {
    renderDisclosure();
    const trigger = screen.getByRole("button", { name: "Core lines" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(trigger.dataset["state"]).toBe("open");
    let leaked = false;
    const pageListener = () => {
      leaked = true;
    };
    window.addEventListener("keydown", pageListener);
    fireEvent.keyDown(trigger, { key: "Escape" });
    window.removeEventListener("keydown", pageListener);
    expect(trigger.dataset["state"]).toBe("closed");
    expect(document.activeElement).toBe(trigger);
    expect(leaked).toBe(false);
  });
});
