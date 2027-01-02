// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToolbarButton } from ".";
import { ToolbarButtonVariants } from "./types";

describe("ToolbarButton", () => {
  it("renders a type=button skin and fires onClick", () => {
    const onClick = vi.fn();
    render(<ToolbarButton onClick={onClick}>Filter</ToolbarButton>);
    const button = screen.getByRole("button", { name: "Filter" });
    expect(button.getAttribute("type")).toBe("button");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is boxed by default and ghost or outlined when asked", () => {
    render(
      <>
        <ToolbarButton>Filter</ToolbarButton>
        <ToolbarButton variant={ToolbarButtonVariants.GHOST}>
          Collapse
        </ToolbarButton>
        <ToolbarButton variant={ToolbarButtonVariants.OUTLINED}>
          Start
        </ToolbarButton>
      </>,
    );
    expect(
      screen
        .getByRole("button", { name: "Filter" })
        .getAttribute("data-variant"),
    ).toBe("boxed");
    expect(
      screen
        .getByRole("button", { name: "Collapse" })
        .getAttribute("data-variant"),
    ).toBe("ghost");
    expect(
      screen
        .getByRole("button", { name: "Start" })
        .getAttribute("data-variant"),
    ).toBe("outlined");
  });
});
