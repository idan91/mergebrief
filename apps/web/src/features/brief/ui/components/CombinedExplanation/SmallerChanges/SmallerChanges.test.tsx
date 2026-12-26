// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CombinedSmallerChange } from "types/combined";

import { makeCombinedResult } from "../../../../test-utils/fixtures";
import { SmallerChanges } from ".";

const { answer } = makeCombinedResult(
  { base: "a".repeat(40), head: "b".repeat(40) },
  "2026-12-20T12:00:00.000Z",
);
const { label: _label, ...passage } = answer.outcomes[0]!.first;
const CHANGES: readonly CombinedSmallerChange[] = [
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

  it("says so when the code is not in the diff below", () => {
    render(<SmallerChanges changes={CHANGES} onOpenCode={() => false} />);
    const link = getLink("View code");
    fireEvent.click(link);
    expect(screen.getByText(/could not be matched/)).toBeTruthy();
    expect(document.activeElement).toBe(link);
  });
});
