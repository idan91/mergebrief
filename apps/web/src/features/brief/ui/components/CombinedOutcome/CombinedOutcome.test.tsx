// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import {
  PassageKinds,
  type CombinedOutcome,
  type CombinedPassage,
} from "types/combined";
import { DiffSides } from "types/comments";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@web/components/Button";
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
  it("shows gaps and opens the first passage without expanding", () => {
    const open = vi.fn();
    const toggle = vi.fn();
    render(
      <CombinedOutcomeView
        outcome={outcome}
        expanded={false}
        onToggle={toggle}
        onOpenCode={open}
        planActions={<Button>Revisit</Button>}
      />,
    );

    expect(
      screen.getByRole("heading", { name: outcome.title, level: 3 }),
    ).toBeTruthy();
    expect(screen.getByText("Enter").tagName).toBe("CODE");
    expect(screen.getByText("1 related passage is unavailable.")).toBeTruthy();
    expect(screen.queryByText("return;")).toBeNull();
    const revisit = screen.getByRole("button", { name: "Revisit" });
    expect(revisit.parentElement).toBe(
      screen.getByRole("button", { name: "Snippet" }).parentElement,
    );
    fireEvent.click(screen.getByRole("button", { name: "View code" }));
    expect(open).toHaveBeenCalledWith(first);
    expect(toggle).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Snippet", expanded: false }),
    );
    expect(toggle).toHaveBeenCalledOnce();
  });

  it("keeps 30 passages in order and opens the chosen old side", () => {
    const open = vi.fn();
    const toggle = vi.fn();
    const previous: CombinedPassage = {
      ...first,
      kind: PassageKinds.TEST,
      ref: "cc99aa88",
      side: DiffSides.OLD,
      path: "test/Dropdown.test.ts",
      startLine: 30,
      endLine: 30,
      startId: 150,
      endId: 150,
      lines: ["selectPendingItem();"],
    };
    const documents = Array.from({ length: 28 }, (_, index) => ({
      ...first,
      kind: PassageKinds.DOCUMENTATION,
      path: `notes/${index}.md`,
    }));
    const item = { ...outcome, related: [...documents, previous] };
    render(
      <CombinedOutcomeView
        outcome={item}
        expanded
        onToggle={toggle}
        onOpenCode={open}
      />,
    );

    const list = screen.getByRole("combobox", {
      name: "Evidence for Keyboard selection",
    });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(30);
    expect(options[0]?.textContent).toContain("First");
    expect(options[29]?.textContent).toContain("Related");
    expect(screen.getByText("if (waiting) {")).toBeTruthy();
    expect(screen.getByText("return;").textContent).toBe("  return;");
    expect(screen.getByText("}")).toBeTruthy();
    expect(screen.getByText("16")).toBeTruthy();

    list.focus();
    fireEvent.change(list, { target: { value: "29" } });
    expect(document.activeElement).toBe(list);
    expect(screen.queryByText("return;")).toBeNull();
    expect(screen.getByText("selectPendingItem();")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "Before · Test · test/Dropdown.test.ts:30",
    );
    expect(screen.getByRole("status").textContent).toContain("cc99aa88");
    fireEvent.click(screen.getByRole("button", { name: "View test" }));
    expect(open).toHaveBeenCalledWith(previous);
    fireEvent.keyDown(list, { key: "Escape" });
    expect(toggle).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Hide snippet" }),
    );
  });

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
    render(
      <CombinedOutcomeView
        outcome={item}
        expanded={false}
        onToggle={vi.fn()}
        onOpenCode={vi.fn()}
      />,
    );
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
    expect(
      screen.getByRole("button", { name: "Snippet", expanded: false }),
    ).toBeTruthy();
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
        expanded={false}
        onToggle={vi.fn()}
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
    expect(
      screen.getByRole("button", { name: "Snippet", expanded: false }),
    ).toBeTruthy();
  });

  it("shows a quiet edit as plain text with no invented extra evidence", () => {
    const comment = {
      ...first,
      kind: PassageKinds.COMMENT,
      lines: ["// choose a row", "", "// <b>unchanged</b>"],
    };
    const item = {
      ...outcome,
      first: comment,
      explanation: "<a href='test'>Details</a>",
      gaps: [],
    };
    const open = vi.fn();
    render(
      <CombinedOutcomeView
        outcome={item}
        expanded
        onToggle={vi.fn()}
        onOpenCode={open}
      />,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(item.explanation)).toBeTruthy();
    expect(screen.getByText("// <b>unchanged</b>")).toBeTruthy();
    expect(screen.getByText("15")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("figure")).toBeNull();
    expect(screen.queryByText(/unavailable/)).toBeNull();
    expect(screen.getByRole("status").textContent).toContain(
      "After · Comment · src/Dropdown.tsx:14–16",
    );
    const action = screen.getByRole("button", { name: "View comment" });
    fireEvent.click(action);
    expect(document.activeElement).toBe(action);
    expect(open).toHaveBeenCalledWith(comment);
  });

  it("distinguishes the snippet controls for eight outcomes", () => {
    const items = Array.from({ length: 8 }, (_, index) => ({
      ...outcome,
      id: String(index + 1),
      title: `Change ${index + 1}`,
    }));
    render(
      <>
        {items.map((item) => (
          <CombinedOutcomeView
            key={item.id}
            outcome={item}
            expanded={false}
            onToggle={vi.fn()}
            onOpenCode={vi.fn()}
          />
        ))}
      </>,
    );
    const controls = screen.getAllByRole("button", { name: "Snippet" });
    expect(controls).toHaveLength(8);
    expect(
      screen.getByRole("button", { name: "Snippet", description: "Change 8" }),
    ).toBeTruthy();
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
  });
});
