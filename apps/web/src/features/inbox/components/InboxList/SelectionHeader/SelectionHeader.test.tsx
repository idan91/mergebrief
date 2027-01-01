// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { InboxArchivedFilters } from "types/inbox";
import { describe, expect, it, vi } from "vitest";

import { LiveReadStates, type LiveReadState } from "../../../types";
import { SelectionHeader, type SelectionHeaderProps } from ".";

function renderHeader(overrides: Partial<SelectionHeaderProps> = {}) {
  const handlers = {
    onSelectPage: vi.fn(),
    onSelectAllMatching: vi.fn(),
    onClearAllMatching: vi.fn(),
    onArchive: vi.fn(),
    onDelete: vi.fn(),
    onClear: vi.fn(),
    onStartSelecting: vi.fn(),
  };
  render(
    <SelectionHeader
      allMatching={false}
      allSelected={false}
      archived={InboxArchivedFilters.HIDE}
      busy={false}
      cap={200}
      deletableCount={0}
      pageCount={12}
      selectedCount={0}
      selecting
      someSelected={false}
      total={37}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

const TOTAL_WORDS: [LiveReadState, string][] = [
  [LiveReadStates.DONE, "37 briefs"],
  [LiveReadStates.CHECKING, "Checking GitHub"],
  [LiveReadStates.MISSED, "May be out of date"],
];

describe("SelectionHeader", () => {
  it("states the total and offers Select when nobody is selecting", () => {
    const { onStartSelecting } = renderHeader({
      selecting: false,
      pageCount: 37,
    });
    expect(screen.getByText("37 briefs")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Clear selection" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(onStartSelecting).toHaveBeenCalledOnce();
  });

  it("says how many of the total a page shows", () => {
    renderHeader({ selecting: false });
    expect(screen.getByText("Showing 12 of 37 briefs")).toBeTruthy();
  });

  it.each(TOTAL_WORDS)(
    "marks what stands for the total as %s",
    (liveRead, words) => {
      renderHeader({ selecting: false, pageCount: 37, liveRead });

      expect(screen.getByText(words).getAttribute("data-live-read")).toBe(
        liveRead,
      );
    },
  );

  it("keeps both bulk actions disabled until a row is selected", () => {
    const { onArchive, onDelete } = renderHeader();
    expect(screen.getByText("Nothing selected")).toBeTruthy();
    for (const name of ["Archive", "Delete"]) {
      const action = screen.getByRole("button", { name });
      expect(action.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(action);
    }
    expect(onArchive).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Clear selection" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("checkbox", { name: "Select all on this page" })
        .getAttribute("aria-checked"),
    ).toBeNull();
  });

  it("counts the ticks, the undeletable ones, and offers the three actions", () => {
    const { onArchive, onDelete, onClear } = renderHeader({
      selectedCount: 3,
      deletableCount: 2,
      someSelected: true,
    });

    expect(screen.getByText("3 selected")).toBeTruthy();
    expect(screen.getByText("1 cannot be deleted")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Archive 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getByRole("checkbox", { name: "Select all on this page" })
        .getAttribute("aria-checked"),
    ).toBe("mixed");
  });

  it("offers every matching row once the page is ticked and more exist", () => {
    const { onSelectAllMatching } = renderHeader({
      selectedCount: 12,
      deletableCount: 12,
      allSelected: true,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Select all 37 matching" }),
    );
    expect(onSelectAllMatching).toHaveBeenCalledTimes(1);
  });

  it("names the cap when the matching rows outnumber it", () => {
    renderHeader({
      selectedCount: 12,
      deletableCount: 12,
      allSelected: true,
      total: 437,
    });
    expect(
      screen.getByRole("button", {
        name: "Select the first 200 of 437 matching",
      }),
    ).toBeTruthy();
  });

  it("reads the whole match once chosen, with the way back to the page", () => {
    const { onClearAllMatching } = renderHeader({
      selectedCount: 12,
      deletableCount: 12,
      allSelected: true,
      allMatching: true,
    });

    expect(screen.getByText("All 37 matching selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Archive 37" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Delete matching" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Only this page" }));
    expect(onClearAllMatching).toHaveBeenCalledTimes(1);
  });

  it("holds Delete at zero deletable and every action while busy", () => {
    renderHeader({ selectedCount: 2, deletableCount: 0 });
    expect(
      screen
        .getByRole("button", { name: "Delete 0" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    cleanup();

    renderHeader({ selectedCount: 2, deletableCount: 2, busy: true });
    for (const name of ["Archive 2", "Delete 2", "Clear selection"]) {
      expect(
        screen.getByRole("button", { name }).getAttribute("aria-disabled"),
      ).toBe("true");
    }
  });

  it("holds the page checkbox and the matching links while busy", () => {
    const { onSelectAllMatching } = renderHeader({
      selectedCount: 12,
      deletableCount: 12,
      allSelected: true,
      busy: true,
    });
    const page = screen.getByRole("checkbox", {
      name: "Select all on this page",
    });
    expect(page.hasAttribute("disabled")).toBe(true);
    const link = screen.getByRole("button", {
      name: "Select all 37 matching",
    });
    expect(link.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(link);
    expect(onSelectAllMatching).not.toHaveBeenCalled();
    cleanup();

    const { onClearAllMatching } = renderHeader({
      selectedCount: 12,
      deletableCount: 12,
      allSelected: true,
      allMatching: true,
      busy: true,
    });
    const back = screen.getByRole("button", { name: "Only this page" });
    expect(back.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(back);
    expect(onClearAllMatching).not.toHaveBeenCalled();
  });

  it("focus follows the link swap between the match and the page", () => {
    function Stage() {
      const [allMatching, setAllMatching] = useState(false);
      return (
        <SelectionHeader
          allMatching={allMatching}
          allSelected
          archived={InboxArchivedFilters.HIDE}
          busy={false}
          cap={200}
          deletableCount={12}
          pageCount={12}
          selectedCount={12}
          selecting
          someSelected={false}
          total={37}
          onArchive={vi.fn()}
          onClear={vi.fn()}
          onClearAllMatching={() => setAllMatching(false)}
          onDelete={vi.fn()}
          onSelectAllMatching={() => setAllMatching(true)}
          onSelectPage={vi.fn()}
          onStartSelecting={vi.fn()}
        />
      );
    }
    render(<Stage />);

    fireEvent.click(
      screen.getByRole("button", { name: "Select all 37 matching" }),
    );
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Only this page" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Only this page" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Select all 37 matching" }),
    );
  });

  it("reads Unarchive in the archived view", () => {
    renderHeader({
      archived: InboxArchivedFilters.ONLY,
      selectedCount: 2,
      deletableCount: 1,
    });
    expect(screen.getByRole("button", { name: "Unarchive 2" })).toBeTruthy();
  });
});
