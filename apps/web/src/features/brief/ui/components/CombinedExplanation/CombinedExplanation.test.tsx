// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { makeCombinedResult } from "../../../test-utils/fixtures";
import { CombinedExplanation } from ".";

const result = makeCombinedResult(
  { base: "a".repeat(40), head: "b".repeat(40) },
  "2026-12-20T12:00:00.000Z",
);

it("shows the headline, summary and outcomes before jumping to code", () => {
  const jump = vi.fn();
  render(<CombinedExplanation result={result} onReview={jump} />);
  expect(
    screen.getByRole("heading", { level: 2, name: result.answer.headline }),
  ).toBeTruthy();
  expect(screen.getByText(result.answer.summary)).toBeTruthy();
  expect(screen.getByRole("article", { name: "Refresh" })).toBeTruthy();
  expect(screen.getByText("Poll sooner.")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to code review" }),
  );
  expect(jump).toHaveBeenCalledOnce();
});

it("opens with the area and reason of a newer answer", () => {
  const area = "Lists: the pages that show pull requests.";
  const answer = { ...result.answer, summary: "", area, why: "Too slow." };
  render(<CombinedExplanation result={{ ...result, answer }} />);
  const heading = screen.getByRole("heading", { level: 2 });
  expect(heading.nextElementSibling?.tagName).toBe("DL");
  expect(screen.getByText(area)).toBeTruthy();
  expect(screen.getByText("Too slow.")).toBeTruthy();
});

it("leads from the check to the outcome it is about", () => {
  const check = { text: "Polling stops on error.", outcomeId: "1" };
  const answer = { ...result.answer, check };
  render(<CombinedExplanation result={{ ...result, answer }} />);
  const heading = screen.getByRole("heading", { name: "Refresh" });
  heading.scrollIntoView = vi.fn();
  fireEvent.click(screen.getByRole("button", { name: "Go to it" }));
  expect(heading.scrollIntoView).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(heading);
});

it("explains a term where the answer first uses it", () => {
  const terms = [{ term: "poll", meaning: "Asking again on a timer." }];
  const answer = { ...result.answer, why: "A poll was slow.", terms };
  render(<CombinedExplanation result={{ ...result, answer }} />);
  const [first, ...rest] = screen.getAllByRole("button", { name: /^poll$/i });
  expect(first?.parentElement?.textContent).toBe("A poll was slow.");
  expect(rest).toEqual([]);
});

it("keeps revision hashes, counts and gap codes out of the reader", () => {
  const [outcome] = result.answer.outcomes;
  const outcomes = [{ ...outcome!, gaps: ["invalid-related"] }];
  const { container } = render(
    <CombinedExplanation
      result={{ ...result, answer: { ...result.answer, outcomes } }}
    />,
  );
  expect(container.textContent).not.toMatch(/[ab]{7}|invalid-related|outcome/);
  expect(
    screen.queryByRole("button", { name: "Continue to code review" }),
  ).toBeNull();
});

it("says how many changes were left out and drops an empty summary", () => {
  const answer = { ...result.answer, summary: "", omitted: 2 };
  render(<CombinedExplanation result={{ ...result, answer }} />);
  expect(
    screen.getByText(
      "2 more changes could not be tied to the code, so they are not shown.",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(result.answer.summary)).toBeNull();
});

it("names the generated files it did not read, and nothing without any", () => {
  const answer = { ...result.answer, shortened: ["meta/snapshot.json"] };
  const { rerender } = render(
    <CombinedExplanation result={{ ...result, answer }} />,
  );
  expect(screen.getByText("meta/snapshot.json")).toBeTruthy();
  rerender(<CombinedExplanation result={result} />);
  expect(screen.queryByText(/generated file/)).toBeNull();
});

it("toggles snippets and recovers when code is unavailable", () => {
  render(<CombinedExplanation result={result} />);
  expect(screen.queryByText("poll();")).toBeNull();
  const all = screen.getByRole("switch", {
    name: "Show snippets",
    checked: false,
  });
  fireEvent.click(all);
  expect(all.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("poll();")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide snippet" }));
  expect(screen.queryByText("poll();")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "View code" }));
  expect(screen.getByText(/could not be matched/)).toBeTruthy();
  expect(screen.getByText("poll();")).toBeTruthy();
});

it("releases linked context on result changes and removal", () => {
  const display = vi.fn();
  const { rerender, unmount } = render(
    <CombinedExplanation
      result={result}
      onDisplay={display}
      summary={`${result.answer.headline} ${result.answer.summary}`}
    />,
  );
  expect(display).toHaveBeenLastCalledWith(result);
  const next = { ...result, id: "999" };
  rerender(
    <CombinedExplanation
      result={next}
      onDisplay={display}
      summary="Another change."
    />,
  );
  expect(display).toHaveBeenLastCalledWith(next);
  unmount();
  expect(display).toHaveBeenLastCalledWith(undefined);
});

it("keeps a linked warning visible when snippets are closed", () => {
  render(
    <CombinedExplanation
      result={result}
      renderWarnings={(id) => <span>Check {id}</span>}
    />,
  );
  expect(screen.getByText("Check 1")).toBeTruthy();
  expect(screen.queryByText("poll();")).toBeNull();
});
