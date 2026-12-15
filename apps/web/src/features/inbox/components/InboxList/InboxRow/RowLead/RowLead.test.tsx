// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RowLead, type RowLeadProps } from ".";

function renderLead(overrides: Partial<RowLeadProps> = {}): RowLeadProps {
  const props: RowLeadProps = {
    className: undefined,

    title: "Alpha",
    selected: false,
    onSelect: vi.fn(),
    ...overrides,
  };
  render(<RowLead {...props} />);
  return props;
}

describe("RowLead", () => {
  it("opens nothing when a click focuses the checkbox", () => {
    renderLead();

    fireEvent.focus(screen.getByRole("checkbox"));

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("passes a shift-click on as a range", () => {
    const props = renderLead();

    fireEvent.click(screen.getByRole("checkbox"), { shiftKey: true });

    expect(props.onSelect).toHaveBeenCalledWith(true, true);
  });

  it("draws the box alone, in its own column", () => {
    renderLead();
    const label = screen.getByRole("checkbox").closest("label");

    expect(label?.getAttribute("data-variant")).toBe("bare");
    expect(label?.children.length).toBe(2);
  });

  it("keeps the state out of the checkbox's name and description", () => {
    renderLead();
    const checkbox = screen.getByRole("checkbox", { name: "Select Alpha" });

    expect(checkbox.getAttribute("aria-describedby")).toBeNull();
  });
});
