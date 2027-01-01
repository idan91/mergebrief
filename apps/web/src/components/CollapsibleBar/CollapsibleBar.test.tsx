// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CollapsibleBar } from ".";
import { OPEN_BAR_SELECTOR } from "./consts";
import { BarHeadingLevels } from "./types";

describe("CollapsibleBar", () => {
  it("makes the heading the disclosure for its panel", () => {
    const onToggle = vi.fn();
    render(
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        open={false}
        summary="3 items"
        title="Intent check"
        onToggle={onToggle}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );

    const toggle = screen.getByRole("button", { name: /intent check/i });
    expect(toggle.closest("h2")).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(
      toggle.getAttribute("aria-controls") ?? "",
    );
    expect(panel?.hidden).toBe(true);
    expect(screen.getByRole("button", { description: "3 items" })).toBe(toggle);

    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("keeps the summary out of the heading", () => {
    render(
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        open={false}
        summary="5 product changes"
        title="Product diff"
        onToggle={vi.fn()}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading.textContent).toBe("Product diff");
    expect(screen.getByText("5 product changes")).toBeTruthy();
  });

  it("shows the panel when open and names the region by its title", () => {
    render(
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H3}
        open
        summary="3 items"
        title="Conversation"
        onToggle={vi.fn()}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );

    expect(screen.getByRole("region", { name: "Conversation" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /conversation/i }).closest("h3"),
    ).not.toBeNull();
    expect(screen.getByText("Panel body").parentElement?.hidden).toBe(false);
  });

  it("keeps actions and the note outside the toggle", () => {
    render(
      <CollapsibleBar
        actions={<a href="/x">Refresh</a>}
        headingLevel={BarHeadingLevels.H2}
        note={<p>Two comments came later</p>}
        open={false}
        title="Conversation"
        toggleId="conversation-heading"
        onToggle={vi.fn()}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );

    const toggle = screen.getByRole("button", { name: /conversation/i });
    expect(toggle.id).toBe("conversation-heading");
    expect(toggle.contains(screen.getByText("Refresh"))).toBe(false);
    expect(screen.getByText("Two comments came later")).toBeTruthy();
  });

  it("matches the open-bar selector only while open", () => {
    const { container, rerender } = render(
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        open={false}
        title="Intent check"
        onToggle={vi.fn()}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );
    expect(container.querySelector(OPEN_BAR_SELECTOR)).toBeNull();

    rerender(
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        open
        title="Intent check"
        onToggle={vi.fn()}
      >
        <p>Panel body</p>
      </CollapsibleBar>,
    );
    expect(container.querySelector(OPEN_BAR_SELECTOR)).not.toBeNull();
  });
});
