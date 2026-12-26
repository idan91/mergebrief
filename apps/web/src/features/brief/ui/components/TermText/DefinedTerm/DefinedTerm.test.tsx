// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DefinedTerm } from ".";

const MEANING = "What the reviewer reads first.";

function renderTerm() {
  render(
    <p>
      The <DefinedTerm meaning={MEANING}>brief</DefinedTerm> opens.
    </p>,
  );
  return screen.getByRole("button", { name: "brief" });
}

describe("DefinedTerm", () => {
  it("opens its meaning on a tap and closes it on the next", () => {
    const term = renderTerm();
    expect(term.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(term);
    expect(term.getAttribute("aria-expanded")).toBe("true");
    const described = term.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(MEANING);
    fireEvent.click(term);
    expect(screen.queryByText(MEANING)).toBeNull();
  });

  it.each<[string, (term: HTMLElement) => void]>([
    ["a press elsewhere", () => fireEvent.pointerDown(document.body)],
    ["a scroll", () => fireEvent.scroll(window)],
    ["leaving by keyboard", (term) => fireEvent.blur(term)],
    ["Escape", (term) => fireEvent.keyDown(term, { key: "Escape" })],
  ])("closes on %s", (_reason, leave) => {
    const term = renderTerm();
    fireEvent.click(term);
    leave(term);
    expect(term.getAttribute("aria-expanded")).toBe("false");
  });

  it("stays open for a press on the meaning itself", () => {
    const term = renderTerm();
    fireEvent.click(term);
    fireEvent.pointerDown(screen.getByText(MEANING));
    expect(term.getAttribute("aria-expanded")).toBe("true");
  });

  it("opens on keyboard focus and outlasts the scroll it causes", () => {
    const term = renderTerm();
    vi.spyOn(term, "matches").mockImplementation(
      (selector) => selector === ":focus-visible",
    );
    fireEvent.focus(term);
    expect(screen.getByText(MEANING)).toBeTruthy();
    fireEvent.scroll(window);
    expect(screen.getByText(MEANING)).toBeTruthy();
    fireEvent.blur(term);
    expect(screen.queryByText(MEANING)).toBeNull();
  });
});
