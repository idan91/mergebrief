// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "../../../i18n/I18nProvider";
import { DiffViews } from "../types";
import { DiffViewSwitch, type DiffViewSwitchProps } from ".";

function makeSwitch(overrides: Partial<DiffViewSwitchProps> = {}) {
  return (
    <I18nProvider>
      <DiffViewSwitch
        shortcut={overrides.shortcut}
        target={overrides.target ?? DiffViews.SPLIT}
        testId="view-switch"
        onToggle={overrides.onToggle ?? vi.fn()}
      />
    </I18nProvider>
  );
}

afterEach(cleanup);

describe("DiffViewSwitch", () => {
  it("names the view a click leads to and carries it as its target", () => {
    render(makeSwitch({ target: DiffViews.UNIFIED }));

    const button = screen.getByRole("button", {
      name: "Switch to unified view",
    });
    expect(button.getAttribute("data-target")).toBe(DiffViews.UNIFIED);
    expect(button.getAttribute("data-testid")).toBe("view-switch");
  });

  it("names its key to assistive tech only when it has one", () => {
    const view = render(makeSwitch());
    expect(screen.getByRole("button").hasAttribute("aria-keyshortcuts")).toBe(
      false,
    );

    view.rerender(makeSwitch({ shortcut: "d" }));

    expect(screen.getByRole("button").getAttribute("aria-keyshortcuts")).toBe(
      "d",
    );
  });

  it("switches on a click", () => {
    const onToggle = vi.fn();
    render(makeSwitch({ onToggle }));

    fireEvent.click(
      screen.getByRole("button", { name: "Switch to split view" }),
    );

    expect(onToggle).toHaveBeenCalledOnce();
  });
});
