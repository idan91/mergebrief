// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExplanationSmallerChange } from "types/explanation";

import { makeExplanationResult } from "../../../../test-utils/fixtures";
import { SmallerChanges } from ".";

const { answer } = makeExplanationResult(
  { base: "a".repeat(40), head: "b".repeat(40) },
  "2026-12-20T12:00:00.000Z",
);
const { label: _label, ...passage } = answer.outcomes[0]!.first;
const CHANGES: readonly ExplanationSmallerChange[] = [
  { title: "Shorter wait", text: "Two seconds, not five.", passage },
  {
    title: "Clearer name",
    text: "The `poll` option says what it does.",
    passage: { ...passage, label: "Option name" },
  },
];

function getLink(name: string) {
  return screen.getByRole("button", { name });
}

describe("SmallerChanges", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists each change with a link to its code", () => {
    const open = vi.fn(() => true);
    render(<SmallerChanges changes={CHANGES} onOpenCode={open} />);
    const list = screen.getByRole("region", { name: "Smaller changes" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Shorter waitTwo seconds, not five.View code",
      "Clearer nameThe poll option says what it does.Option name",
    ]);
    fireEvent.click(getLink("Option name"));
    expect(open).toHaveBeenCalledExactlyOnceWith(CHANGES[1]);
  });

  it("folds each row to its title on a phone", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(<SmallerChanges changes={CHANGES} onOpenCode={() => true} />);
    const row = getLink("Shorter wait");
    const detail = document.getElementById(row.getAttribute("aria-controls")!);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(detail?.hidden).toBe(true);
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(detail?.hidden).toBe(false);
    expect(detail?.textContent).toBe("Two seconds, not five.View code");
  });

  it("says so when the code is not in the diff below", () => {
    render(<SmallerChanges changes={CHANGES} onOpenCode={() => false} />);
    const link = getLink("View code");
    fireEvent.click(link);
    expect(screen.getByText(/could not be matched/)).toBeTruthy();
    expect(document.activeElement).toBe(link);
  });
});
