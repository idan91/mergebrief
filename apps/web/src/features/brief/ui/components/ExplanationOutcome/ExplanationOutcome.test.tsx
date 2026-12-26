// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  ExplanationVisualChanges,
  ExplanationVisualKinds,
  PassageKinds,
  type ExplanationOutcome,
  type ExplanationPassage,
  type ExplanationVisual,
} from "types/explanation";
import { DiffSides } from "types/comments";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@web/components/Button";

import { ExplanationOutcomeView } from ".";

const first: ExplanationPassage = {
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
const outcome: ExplanationOutcome = {
  id: "1",
  title: "Keyboard selection",
  explanation: "While results load, `Enter` waits.",
  first,
  related: [],
  gaps: ["invalid-related"],
};

describe("ExplanationOutcomeView", () => {
  it("opens the outcome's own passage without expanding", () => {
    const open = vi.fn();
    const toggle = vi.fn();
    render(
      <ExplanationOutcomeView
        outcome={outcome}
        expanded={false}
        onToggle={toggle}
        onOpenCode={open}
        save={<Button>Save for later</Button>}
      />,
    );

    expect(
      screen.getByRole("heading", { name: outcome.title, level: 4 }),
    ).toBeTruthy();
    expect(screen.getByText("Enter").tagName).toBe("CODE");
    expect(screen.queryByText(/invalid-related/)).toBeNull();
    expect(screen.queryByText("return;")).toBeNull();
    expect(screen.getByRole("button", { name: "Save for later" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View code" }));
    expect(open).toHaveBeenCalledWith(first);
    expect(toggle).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Snippet", expanded: false }),
    );
    expect(toggle).toHaveBeenCalledOnce();
  });

  it("folds how it works under the row that opens it", () => {
    const how = "The menu checks `waiting` first.";
    render(
      <ExplanationOutcomeView
        outcome={{ ...outcome, how }}
        expanded={false}
        onToggle={vi.fn()}
        onOpenCode={vi.fn()}
      />,
    );

    const toggle = screen.getByRole("button", { name: "How it works" });
    const line = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(line?.textContent).toBe("The menu checks waiting first.");
    expect(line?.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(line?.hidden).toBe(false);
    expect(line?.previousElementSibling).toContain(toggle);
  });

  it("names each code link by its label, else its file", () => {
    const open = vi.fn();
    const main = { ...first, label: "Waiting check" };
    const cookie = { ...first, startId: 90, label: "Cookie check" };
    const plain = { ...first, startId: 120, path: "docs/notes/menu.md" };
    render(
      <ExplanationOutcomeView
        outcome={{ ...outcome, first: main, related: [cookie, plain] }}
        expanded={false}
        onToggle={vi.fn()}
        onOpenCode={open}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Waiting check" }));
    expect(open).toHaveBeenLastCalledWith(main);
    fireEvent.click(screen.getByRole("button", { name: "Cookie check" }));
    expect(open).toHaveBeenLastCalledWith(cookie);
    const file = screen.getByRole("button", { name: "menu.md" });
    expect(file.title).toBe("docs/notes/menu.md");
    fireEvent.click(file);
    expect(open).toHaveBeenLastCalledWith(plain);
    expect(document.activeElement).toBe(file);
  });

  it("shows a passage the diff does not hold, and closes on Escape", () => {
    const previous: ExplanationPassage = {
      ...first,
      side: DiffSides.OLD,
      path: "test/Dropdown.test.ts",
      startLine: 30,
      endLine: 30,
      startId: 150,
      endId: 150,
      lines: ["selectPendingItem();"],
      label: "Old test",
    };
    const toggle = vi.fn();
    render(
      <ExplanationOutcomeView
        outcome={{ ...outcome, related: [previous] }}
        expanded
        onToggle={toggle}
        onOpenCode={() => false}
      />,
    );
    const own = screen.getByRole("group", {
      name: "Snippet from src/Dropdown.tsx",
    });
    expect(own.textContent).toContain("Dropdown.tsx · 14–16");
    expect(own.textContent).toContain("  return;");

    const link = screen.getByRole("button", { name: "Old test" });
    fireEvent.click(link);
    const snippet = screen.getByRole("group", {
      name: "Snippet from test/Dropdown.test.ts",
    });
    expect(snippet.textContent).toContain("Dropdown.test.ts · 30");
    expect(within(snippet).getByText("Before PR")).toBeTruthy();
    expect(within(snippet).getByText("selectPendingItem();")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "could not be matched",
    );

    fireEvent.keyDown(link, { key: "Escape" });
    expect(toggle).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Snippet", expanded: true }),
    );
  });

  it("marks a snippet the reader has a draft on", () => {
    render(
      <ExplanationOutcomeView
        outcome={outcome}
        expanded
        hasDraft={(passage) => passage === first}
        onToggle={vi.fn()}
        onOpenCode={vi.fn()}
      />,
    );
    expect(screen.getByText("You have a draft here")).toBeTruthy();
  });

  function renderVisual(visual: ExplanationVisual) {
    render(
      <ExplanationOutcomeView
        outcome={{ ...outcome, visual }}
        expanded={false}
        onToggle={vi.fn()}
        onOpenCode={vi.fn()}
      />,
    );
    return within(screen.getByRole("figure", { name: visual.caption }));
  }

  it("names both sides of a comparison and marks what changed", () => {
    const figure = renderVisual({
      kind: ExplanationVisualKinds.COMPARISON,
      caption: "The account menu",
      before: [
        { text: "Sign out", change: ExplanationVisualChanges.REMOVED },
        { text: "Theme" },
      ],
      after: [
        { text: "End `every` session", change: ExplanationVisualChanges.ADDED },
        { text: "Theme", change: ExplanationVisualChanges.CHANGED },
      ],
    });
    const terms = figure.getAllByRole("term").map((term) => term.textContent);
    expect(terms).toEqual(["Before PR", "In this PR"]);
    expect(figure.getByText("Sign out").tagName).toBe("DEL");
    expect(figure.getByText("every").closest("ins")?.textContent).toBe(
      "End every session",
    );
    expect(figure.getAllByText("Theme").map((entry) => entry.tagName)).toEqual([
      "SPAN",
      "MARK",
    ]);
    const changes = figure
      .getAllByRole("definition")
      .map((entry) => entry.textContent);
    expect(changes).toEqual([
      "Removed: Sign out",
      "Theme",
      "Added: End every session",
      "Changed: Theme",
    ]);
  });

  it("pairs each case with its result", () => {
    const figure = renderVisual({
      kind: ExplanationVisualKinds.RESULTS,
      caption: "Using only a token",
      rows: [
        { label: "Read", result: "Allowed" },
        { label: "End", result: "Denied" },
      ],
    });
    expect(figure.getByText("Read").closest("dt")).toBeTruthy();
    expect(figure.getByText("Denied").closest("dd")).toBeTruthy();
  });

  it("sets each case before the change beside the same case after it", () => {
    const figure = renderVisual({
      kind: ExplanationVisualKinds.CASES,
      caption: "Using only a token",
      rows: [
        { label: "Read", before: "Allowed", after: "Allowed" },
        { label: "End", before: "Allowed", after: "Denied" },
      ],
    });
    const table = figure.getByRole("table", { name: "Using only a token" });
    const heads = within(table).getAllByRole("columnheader");
    expect(heads.map((head) => head.textContent)).toEqual([
      "Case",
      "Before PR",
      "In this PR",
    ]);
    const kept = within(table).getByRole("row", {
      name: "Read Allowed Allowed",
    });
    const changed = within(table).getByRole("row", {
      name: "End Allowed Denied",
    });
    expect(kept.dataset["same"]).toBe("true");
    expect(changed.dataset["same"]).toBeUndefined();
  });

  it("shows one state at a time and switches between them", () => {
    const row = { label: "Menu" };
    const figure = renderVisual({
      kind: ExplanationVisualKinds.STATES,
      caption: "After the request",
      states: [
        { label: "Failed", rows: [{ ...row, result: "Stays open" }] },
        {
          label: "Done",
          rows: [{ ...row, result: "Closes" }],
          note: "Focus moves to sign in",
        },
      ],
    });
    const readShown = () =>
      figure.getAllByRole("definition").map((entry) => entry.textContent);
    expect(readShown()).toEqual(["Stays open"]);
    fireEvent.click(figure.getByRole("radio", { name: "Done" }));
    expect(readShown()).toEqual(["Closes"]);
    expect(
      figure.getByText("Focus moves to sign in").closest("[aria-hidden]"),
    ).toBeNull();
  });

  it("lists steps in order", () => {
    const figure = renderVisual({
      kind: ExplanationVisualKinds.STEPS,
      caption: "One request",
      steps: [
        { label: "Check the row", detail: "Inside the lock" },
        { label: "Save" },
      ],
    });
    const steps = figure.getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      "1Check the rowInside the lock",
      "2Save",
    ]);
  });

  it("reads a table by row and column", () => {
    const figure = renderVisual({
      kind: ExplanationVisualKinds.TABLE,
      caption: "While results load",
      columns: ["Input", "Waiting", "Ready"],
      rows: [
        ["Click", "Ignored", "Selects"],
        ["Enter", "Waits", "Selects"],
      ],
    });
    expect(
      figure.getByRole("table", { name: "While results load" }),
    ).toBeTruthy();
    expect(figure.getByRole("columnheader", { name: "Ready" })).toBeTruthy();
    const row = figure.getByRole("row", { name: "Enter Waits Selects" });
    expect(within(row).getByRole("rowheader", { name: "Enter" })).toBeTruthy();
  });

  it("shows markup in an answer or its code as plain text", () => {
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
      <ExplanationOutcomeView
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
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("figure")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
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
          <ExplanationOutcomeView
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
  });
});
