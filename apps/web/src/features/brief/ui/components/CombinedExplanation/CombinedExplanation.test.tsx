// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { makeCombinedResult } from "../../../test-utils/fixtures";
import { CombinedExplanation } from ".";

const result = makeCombinedResult(
  { base: "a".repeat(40), head: "b".repeat(40) },
  "2026-12-20T12:00:00.000Z",
);

it("shows the lead, revision and consequences before jumping to code", () => {
  const jump = vi.fn();
  render(<CombinedExplanation result={result} onReview={jump} />);
  expect(
    screen.getByRole("heading", { level: 2, name: result.answer.lead }),
  ).toBeTruthy();
  expect(screen.getByRole("article", { name: "Refresh" })).toBeTruthy();
  expect(screen.getByText("Poll sooner.")).toBeTruthy();
  expect(screen.getByText("1 featured outcome")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Code review" }));
  expect(jump).toHaveBeenCalledOnce();
});

it("keeps eight featured outcomes and reports gaps before expansion", () => {
  const outcomes = Array.from({ length: 8 }, (_, index) => ({
    ...result.answer.outcomes[0]!,
    id: String(index),
    title: `Change ${index}`,
    gaps: ["invalid-related"],
  }));
  render(
    <CombinedExplanation
      result={{ ...result, answer: { ...result.answer, outcomes } }}
    />,
  );
  expect(screen.getAllByRole("article")).toHaveLength(8);
  expect(screen.getAllByText("1 related passage is unavailable.")).toHaveLength(
    8,
  );
  expect(screen.queryByRole("button", { name: "Code review" })).toBeNull();
});

it("toggles snippets and recovers when code is unavailable", () => {
  render(<CombinedExplanation result={result} />);
  expect(screen.queryByText("poll();")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show snippets" }));
  expect(screen.getByText("poll();")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide snippet" }));
  expect(screen.queryByText("poll();")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "View code" }));
  expect(screen.getByText(/exact range is unavailable/)).toBeTruthy();
  expect(screen.getByText("poll();")).toBeTruthy();
});
