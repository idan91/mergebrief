// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { InboxEmptinesses } from "../../types";
import { EmptyInbox, type EmptyInboxProps } from ".";

function renderEmptyInbox(
  props: Pick<EmptyInboxProps, "reason"> & Partial<EmptyInboxProps>,
) {
  const handlers = {
    onClear: vi.fn(),
    onShowArchived: vi.fn(),
    onShowAll: vi.fn(),
    onShowHidden: vi.fn(),
    onShowInbox: vi.fn(),
  };
  render(
    <EmptyInbox archivedTotal={0} defaultStatus {...handlers} {...props} />,
  );
  return handlers;
}

describe("EmptyInbox", () => {
  it("filtered to nothing explains the default status and clears", () => {
    const { onClear } = renderEmptyInbox({ reason: InboxEmptinesses.FILTERED });

    expect(
      screen.getByRole("heading", {
        name: "No pull requests match these filters",
      }),
    ).toBeTruthy();
    expect(screen.getByText(/hidden by default/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear search and filters" }),
    );
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("nothing open and no filter set offers the hidden rows, not Clear", () => {
    const { onShowHidden } = renderEmptyInbox({
      reason: InboxEmptinesses.HIDDEN_BY_DEFAULT,
    });

    expect(
      screen.getByRole("heading", { name: "No open pull requests" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Clear search and filters" }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Show merged and closed" }),
    );
    expect(onShowHidden).toHaveBeenCalledTimes(1);
  });

  it("leaves the default-status line out once Status is changed", () => {
    renderEmptyInbox({
      defaultStatus: false,
      reason: InboxEmptinesses.FILTERED,
    });

    expect(screen.queryByText(/hidden by default/)).toBeNull();
  });

  it("an empty held view says nothing is held and offers every row", () => {
    const { onShowAll } = renderEmptyInbox({
      reason: InboxEmptinesses.HELD_ONLY,
    });

    expect(
      screen.getByRole("heading", { name: "No held pull requests" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(onShowAll).toHaveBeenCalledTimes(1);
  });

  it("an empty archived view offers the way back to the Inbox", () => {
    const { onShowInbox } = renderEmptyInbox({
      reason: InboxEmptinesses.ARCHIVED_ONLY,
    });

    expect(
      screen.getByRole("heading", { name: "No archived pull requests" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Inbox" }));
    expect(onShowInbox).toHaveBeenCalledTimes(1);
  });

  it("everything archived names the count and opens the archived view", () => {
    const { onShowArchived } = renderEmptyInbox({
      archivedTotal: 3,
      reason: InboxEmptinesses.ALL_ARCHIVED,
    });

    expect(
      screen.getByRole("heading", { name: "3 pull requests are archived" }),
    ).toBeTruthy();
    expect(screen.getByText(/new brief lands/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show archived" }));
    expect(onShowArchived).toHaveBeenCalledTimes(1);
  });
});
