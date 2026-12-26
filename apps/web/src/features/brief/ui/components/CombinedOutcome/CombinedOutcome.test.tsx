// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import {
  PassageKinds,
  type CombinedOutcome,
  type CombinedPassage,
} from "types/combined";
import { DiffSides } from "types/comments";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";

import { CombinedOutcomeView } from ".";

const first: CombinedPassage = {
  kind: PassageKinds.CODE,
  path: "src/Dropdown.tsx",
  ref: "ab12cd34",
  side: DiffSides.NEW,
  hunk: 1,
  startId: 60,
  endId: 62,
  startLine: 14,
  endLine: 16,
  lines: ["if (waiting) {", "  return;", "}"],
};
const outcome: CombinedOutcome = {
  id: "1",
  title: "Keyboard selection",
  explanation: "While results load, `Enter` waits.",
  first,
  related: [],
  gaps: ["invalid-related"],
};

afterEach(resetMediaQueries);

describe("CombinedOutcomeView", () => {
  it("keeps every condition and result when a phone table folds", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const item = {
      ...outcome,
      table: [
        ["Input", "Waiting", "Ready"],
        ["Click", "Ignored", "Selects"],
        ["Enter", "Waits", "Selects"],
      ],
    };
    render(<CombinedOutcomeView outcome={item} onOpenCode={vi.fn()} />);
    const toggle = screen.getByRole("button", {
      name: "Example · Input",
      expanded: false,
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("Click")).toBeTruthy();
    expect(screen.getAllByText("Waiting")).toHaveLength(2);
    expect(screen.getByText("Waits")).toBeTruthy();
    expect(screen.getAllByText("Selects")).toHaveLength(2);

    fireEvent.click(toggle);
    expect(screen.getByRole("table", { name: outcome.title })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Ready" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "Enter" })).toBeTruthy();
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(screen.queryByRole("table")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("switches only the local comparison and opens named diagram evidence", () => {
    const open = vi.fn();
    const item = {
      ...outcome,
      table: [
        ["Input", "Now"],
        ["Enter", "Waits"],
      ],
    };
    const examples = [
      {
        label: "Previous brief",
        table: [
          ["Input", "Previously"],
          ["Enter", "Selected"],
        ],
      },
    ];
    const caller = { ...first, path: "src/Picker.tsx" };
    const diagram = {
      caption: "The picker supplies the pending state.",
      steps: [
        { label: "Picker", passage: caller },
        { label: "Dropdown", passage: first },
      ],
    };
    render(
      <CombinedOutcomeView
        outcome={item}
        onOpenCode={open}
        examples={examples}
        diagram={diagram}
      />,
    );
    expect(screen.getByRole("cell", { name: "Waits" })).toBeTruthy();
    fireEvent.change(
      screen.getByRole("combobox", {
        name: "Comparison for Keyboard selection",
      }),
      { target: { value: "1" } },
    );
    expect(screen.getByRole("cell", { name: "Selected" })).toBeTruthy();
    expect(screen.queryByRole("cell", { name: "Waits" })).toBeNull();
    expect(screen.getByRole("figure", { name: diagram.caption })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Picker" }));
    expect(open).toHaveBeenCalledWith(caller);
  });
});
