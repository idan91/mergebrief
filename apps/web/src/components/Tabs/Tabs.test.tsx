// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MOBILE_QUERY, MOBILE_WIDTH_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import { Tabs } from ".";
import { TabsVariants } from "./types";
import { resolveRevealDistance } from "./utils";

function renderTabs(value: string, onValueChange: (value: string) => void) {
  return render(
    <Tabs value={value} onValueChange={onValueChange}>
      <Tabs.List label="Sections">
        <Tabs.Tab value="a">First</Tabs.Tab>
        <Tabs.Tab value="b">Second</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="a">Panel A</Tabs.Panel>
      <Tabs.Panel value="b">Panel B</Tabs.Panel>
    </Tabs>,
  );
}

function renderRail(value: string, onValueChange: (value: string) => void) {
  return render(
    <Tabs
      value={value}
      variant={TabsVariants.RAIL}
      onValueChange={onValueChange}
    >
      <Tabs.List label="Sections">
        <Tabs.Tab value="a">First</Tabs.Tab>
        <Tabs.Tab value="b">Second</Tabs.Tab>
        <Tabs.Tab value="c">Third</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="a">Panel A</Tabs.Panel>
      <Tabs.Panel value="b">Panel B</Tabs.Panel>
      <Tabs.Panel value="c">Panel C</Tabs.Panel>
    </Tabs>,
  );
}

describe("Tabs rail variant", () => {
  afterEach(resetMediaQueries);

  it("reads as a horizontal tablist once the rail folds into a row", () => {
    setMediaQueryMatches(MOBILE_WIDTH_QUERY, true);
    renderRail("a", () => {});

    const list = screen.getByRole("tablist", { name: "Sections" });
    expect(list.getAttribute("aria-orientation")).toBe("horizontal");
  });

  it("keeps the rail vertical on a wide landscape phone", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    renderRail("a", () => {});
    const list = screen.getByRole("tablist", { name: "Sections" });

    expect(list.getAttribute("aria-orientation")).toBe("vertical");
    expect(list.getAttribute("data-variant")).toBe(TabsVariants.RAIL);
  });

  it("moves with the up and down arrows", () => {
    const onValueChange = vi.fn();
    renderRail("b", onValueChange);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Second" }), {
      key: "ArrowDown",
    });
    fireEvent.keyDown(screen.getByRole("tab", { name: "Second" }), {
      key: "ArrowUp",
    });

    expect(onValueChange.mock.calls).toEqual([["c"], ["a"]]);
  });

  it("moves with the side arrows too", () => {
    const onValueChange = vi.fn();
    renderRail("a", onValueChange);

    fireEvent.keyDown(screen.getByRole("tab", { name: "First" }), {
      key: "ArrowRight",
    });

    expect(onValueChange).toHaveBeenCalledWith("b");
  });

  it("keeps the side arrows alone on the underline variant", () => {
    const onValueChange = vi.fn();
    renderTabs("a", onValueChange);

    fireEvent.keyDown(screen.getByRole("tab", { name: "First" }), {
      key: "ArrowDown",
    });

    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole("tablist").getAttribute("aria-orientation")).toBe(
      "horizontal",
    );
  });
});

describe("Tabs", () => {
  it("joins a tab's badge to its name after a comma", () => {
    render(
      <Tabs value="a" onValueChange={() => {}}>
        <Tabs.List label="Sections">
          <Tabs.Tab badge={<span>2 new</span>} value="a">
            First
          </Tabs.Tab>
          <Tabs.Tab value="b">Second</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="a">Panel A</Tabs.Panel>
        <Tabs.Panel value="b">Panel B</Tabs.Panel>
      </Tabs>,
    );

    const first = screen.getByRole("tab", { name: "First, 2 new" });
    expect(first.lastElementChild?.textContent).toBe(", 2 new");
    expect(screen.getByRole("tab", { name: "Second" }).children).toHaveLength(
      0,
    );
  });

  it("wires the tablist, roving tabindex, and each tab to its panel", () => {
    renderTabs("a", () => {});
    const first = screen.getByRole("tab", { name: "First" });
    const second = screen.getByRole("tab", { name: "Second" });
    const panel = screen.getByRole("tabpanel");

    expect(screen.getByRole("tablist", { name: "Sections" })).toBeTruthy();
    expect(first.getAttribute("aria-selected")).toBe("true");
    expect(first.getAttribute("tabindex")).toBe("0");
    expect(second.getAttribute("aria-selected")).toBe("false");
    expect(second.getAttribute("tabindex")).toBe("-1");
    expect(first.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(first.id);
    expect(panel.textContent).toBe("Panel A");
    expect(screen.getByText("Panel B").hidden).toBe(true);
  });

  it("makes a focusable panel its own tab stop and leaves others out", () => {
    render(
      <Tabs value="a" onValueChange={() => {}}>
        <Tabs.List label="Sections">
          <Tabs.Tab value="a">First</Tabs.Tab>
          <Tabs.Tab value="b">Second</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel focusable value="a">
          Panel A
        </Tabs.Panel>
        <Tabs.Panel value="b">Panel B</Tabs.Panel>
      </Tabs>,
    );

    expect(screen.getByText("Panel A").getAttribute("tabindex")).toBe("0");
    expect(screen.getByText("Panel B").hasAttribute("tabindex")).toBe(false);
  });

  it("selects on click", () => {
    const onValueChange = vi.fn();
    renderTabs("a", onValueChange);

    fireEvent.click(screen.getByRole("tab", { name: "Second" }));

    expect(onValueChange).toHaveBeenCalledWith("b");
  });

  it("scrolls a clicked tab fully into a row that scrolls", () => {
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    renderTabs("a", () => {});

    fireEvent.click(screen.getByRole("tab", { name: "Second" }));

    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
    expect(scrollIntoView.mock.contexts[0]).toBe(
      screen.getByRole("tab", { name: "Second" }),
    );
    scrollIntoView.mockRestore();
  });

  it("scrolls a row sideways to hold a tab selected from outside", () => {
    const scrollBy = vi.fn();
    Element.prototype.scrollBy = scrollBy;
    const boxes = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(function measure(this: Element) {
        const tab = this.getAttribute("role") === "tab";
        return tab ? new DOMRect(280, 0, 90, 40) : new DOMRect(0, 0, 320, 40);
      });

    renderTabs("b", () => {});

    expect(scrollBy).toHaveBeenCalledWith({ left: 50 });
    boxes.mockRestore();
  });

  it("leaves a row alone when the selected tab already sits inside it", () => {
    const scrollBy = vi.fn();
    Element.prototype.scrollBy = scrollBy;

    renderTabs("a", () => {});

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("adds a caller's class to the tablist", () => {
    render(
      <Tabs value="a" onValueChange={() => {}}>
        <Tabs.List className="receipt-tabs" label="Sections">
          <Tabs.Tab value="a">First</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="a">Panel A</Tabs.Panel>
      </Tabs>,
    );

    const list = screen.getByRole("tablist", { name: "Sections" });
    expect(list.classList.contains("receipt-tabs")).toBe(true);
  });

  it("moves and selects with the arrow keys, wrapping, plus Home and End", () => {
    const onValueChange = vi.fn();
    renderTabs("a", onValueChange);
    const first = screen.getByRole("tab", { name: "First" });
    const second = screen.getByRole("tab", { name: "Second" });

    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(onValueChange).toHaveBeenLastCalledWith("b");
    expect(document.activeElement).toBe(second);

    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(onValueChange).toHaveBeenLastCalledWith("b");

    fireEvent.keyDown(second, { key: "Home" });
    expect(onValueChange).toHaveBeenLastCalledWith("a");
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: "End" });
    expect(onValueChange).toHaveBeenLastCalledWith("b");
    expect(onValueChange).toHaveBeenCalledTimes(4);
  });

  it("refuses a sub-component outside the root", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<Tabs.Tab value="a">Lone</Tabs.Tab>)).toThrow(
      "Tabs sub-components render inside <Tabs>",
    );

    vi.restoreAllMocks();
  });
});

describe("resolveRevealDistance", () => {
  const list = { start: 0, end: 320 };

  it("scrolls forward by what a tab hangs past the end", () => {
    expect(resolveRevealDistance(list, { start: 280, end: 370 })).toBe(50);
  });

  it("scrolls back by what a tab hangs before the start", () => {
    expect(resolveRevealDistance(list, { start: -30, end: 60 })).toBe(-30);
  });

  it("stays put for a tab inside the row", () => {
    expect(resolveRevealDistance(list, { start: 10, end: 100 })).toBe(0);
  });
});
