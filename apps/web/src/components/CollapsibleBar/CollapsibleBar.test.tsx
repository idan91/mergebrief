// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CollapsibleBar } from ".";
import { OPEN_BAR_SELECTOR } from "./consts";

describe("CollapsibleBar", () => {
  it("makes the heading the disclosure for its panel", () => {
    const onToggle = vi.fn();
    render(
      <CollapsibleBar
        open={false}
        summary="3 items"
        title="Intent check"
        toggleId="intent-check"
        onToggle={onToggle}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );

    const toggle = screen.getByRole("button", { name: /intent check/i });
    expect(toggle.closest("h2")).not.toBeNull();
    expect(toggle.id).toBe("intent-check");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(
      toggle.getAttribute("aria-controls") ?? "",
    );
    expect(panel?.hidden).toBe(true);
    expect(toggle.textContent).toContain("3 items");

    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("shows the panel when open and names the region by its title", () => {
    render(
      <CollapsibleBar
        open
        summary="3 items"
        title="Conversation"
        onToggle={vi.fn()}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );

    expect(screen.getByRole("region", { name: "Conversation" })).toBeTruthy();
    expect(screen.getByText("Panel body").parentElement?.hidden).toBe(false);
  });

  it("matches the open-bar selector only while open", () => {
    const { container, rerender } = render(
      <CollapsibleBar open={false} title="Intent check" onToggle={vi.fn()}>
        <p>Panel body</p>
      </CollapsibleBar>,
    );
    expect(container.querySelector(OPEN_BAR_SELECTOR)).toBeNull();

    rerender(
      <CollapsibleBar open title="Intent check" onToggle={vi.fn()}>
        <p>Panel body</p>
      </CollapsibleBar>,
    );
    expect(container.querySelector(OPEN_BAR_SELECTOR)).not.toBeNull();
  });
});
