// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeExplanationResult } from "../../../test-utils/fixtures";
import { Explanation } from ".";

const result = makeExplanationResult(
  { base: "a".repeat(40), head: "b".repeat(40) },
  "2026-12-20T12:00:00.000Z",
);

it("shows the headline, the summary and a counted list of main changes", () => {
  render(<Explanation result={result} />);
  expect(
    screen.getByRole("heading", { level: 2, name: result.answer.headline }),
  ).toBeTruthy();
  expect(screen.getByText(result.answer.summary)).toBeTruthy();
  const main = screen.getByRole("region", { name: "Main changes" });
  const title = within(main).getByRole("heading", { level: 3 });
  expect(title.nextElementSibling?.textContent).toBe("1");
  expect(within(main).getByRole("article", { name: "Refresh" })).toBeTruthy();
  expect(screen.getByText("Poll sooner.")).toBeTruthy();
});

it("opens with the area and reason of a newer answer", () => {
  const area = "Lists: the pages that show pull requests.";
  const answer = { ...result.answer, summary: "", area, why: "Too slow." };
  render(<Explanation result={{ ...result, answer }} />);
  const heading = screen.getByRole("heading", { level: 2 });
  expect(heading.nextElementSibling?.tagName).toBe("DL");
  expect(screen.getByText(area)).toBeTruthy();
  expect(screen.getByText("Too slow.")).toBeTruthy();
});

it("leads from the check to the outcome it is about", () => {
  const check = { text: "Polling stops on error.", outcomeId: "1" };
  const answer = { ...result.answer, check };
  render(<Explanation result={{ ...result, answer }} />);
  const heading = screen.getByRole("heading", { name: "Refresh" });
  heading.scrollIntoView = vi.fn();
  fireEvent.click(screen.getByRole("button", { name: "Go to it" }));
  expect(heading.scrollIntoView).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(heading);
});

it("explains a term where the answer first uses it", () => {
  const terms = [{ term: "poll", meaning: "Asking again on a timer." }];
  const answer = { ...result.answer, why: "A poll was slow.", terms };
  render(<Explanation result={{ ...result, answer }} />);
  const [first, ...rest] = screen.getAllByRole("button", { name: /^poll$/i });
  expect(first?.parentElement?.textContent).toBe("A poll was slow.");
  expect(rest).toEqual([]);
});

it("keeps revision hashes, counts and gap codes out of the reader", () => {
  const [outcome] = result.answer.outcomes;
  const outcomes = [{ ...outcome!, gaps: ["invalid-related"] }];
  const { container } = render(
    <Explanation
      result={{ ...result, answer: { ...result.answer, outcomes } }}
    />,
  );
  expect(container.textContent).not.toMatch(/[ab]{7}|invalid-related|outcome/);
});

it("says how many changes were left out and drops an empty summary", () => {
  const answer = { ...result.answer, summary: "", omitted: 2 };
  render(<Explanation result={{ ...result, answer }} />);
  expect(
    screen.getByText(
      "2 more changes could not be tied to the code, so they are not shown.",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(result.answer.summary)).toBeNull();
});

it("names the generated files it did not read, and nothing without any", () => {
  const answer = { ...result.answer, shortened: ["meta/snapshot.json"] };
  const { rerender } = render(<Explanation result={{ ...result, answer }} />);
  expect(screen.getByText("meta/snapshot.json")).toBeTruthy();
  rerender(<Explanation result={result} />);
  expect(screen.queryByText(/generated file/)).toBeNull();
});

describe("an answer in sections", () => {
  afterEach(() => vi.unstubAllGlobals());

  const [outcome] = result.answer.outcomes;
  const passage = outcome!.first;
  const answer = {
    ...result.answer,
    sections: [
      { title: "Billing", text: "Invoices change." },
      { title: "Lists", text: "Pages load sooner." },
    ],
    outcomes: [
      { ...outcome!, id: "1", title: "Send invoices", section: 1 },
      { ...outcome!, id: "2", title: "Load pages", section: 2 },
    ],
    smaller: [
      { title: "Shorter wait", text: "Two seconds.", passage, section: 2 },
    ],
  };

  it("puts each change under its own section", () => {
    render(<Explanation result={{ ...result, answer }} />);
    expect(screen.queryByText("Main changes")).toBeNull();
    const lists = screen.getByRole("region", { name: "Lists" });
    expect(
      within(lists).getByRole("article", { name: "Load pages" }),
    ).toBeTruthy();
    expect(
      within(lists).getByRole("heading", { level: 4, name: "Smaller changes" }),
    ).toBeTruthy();
    expect(within(lists).queryByText("Send invoices")).toBeNull();
  });

  it("leads from the list of areas to a section", () => {
    render(<Explanation result={{ ...result, answer }} />);
    const index = screen.getByRole("navigation", { name: "Changes by area" });
    expect(within(index).getByText("Pages load sooner.")).toBeTruthy();
    const heading = screen.getByRole("heading", { level: 3, name: "Lists" });
    heading.scrollIntoView = vi.fn();
    fireEvent.click(within(index).getByRole("button", { name: "Lists" }));
    expect(document.activeElement).toBe(heading);
  });

  it("explains a term in the list of areas", () => {
    const terms = [{ term: "invoices", meaning: "Bills sent each month." }];
    render(
      <Explanation result={{ ...result, answer: { ...answer, terms } }} />,
    );
    const index = screen.getByRole("navigation", { name: "Changes by area" });
    expect(
      within(index).getByRole("button", { name: "Invoices" }),
    ).toBeTruthy();
  });

  it("explains a term used only in the headline", () => {
    const terms = [{ term: "ledger", meaning: "The list of payments." }];
    const changed = { ...answer, headline: "The ledger opens.", terms };
    render(<Explanation result={{ ...result, answer: changed }} />);
    expect(screen.getByRole("button", { name: "ledger" })).toBeTruthy();
  });

  it("keeps a headline definition visible when a detail repeats it", () => {
    const terms = [{ term: "ledger", meaning: "The list of payments." }];
    const outcomes = answer.outcomes.map((item) => ({
      ...item,
      how: "A ledger opens.",
    }));
    const changed = {
      ...answer,
      headline: "The ledger opens.",
      outcomes,
      terms,
    };
    render(<Explanation result={{ ...result, answer: changed }} />);
    const headline = screen.getByRole("heading", { level: 2 });
    expect(
      within(headline).getByRole("button", { name: "ledger" }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: "ledger", hidden: true }),
    ).toHaveLength(1);
  });

  it("explains a section title without nesting buttons", () => {
    const terms = [{ term: "billing", meaning: "How we collect payment." }];
    const changed = { ...answer, terms };
    render(<Explanation result={{ ...result, answer: changed }} />);

    const heading = screen.getByRole("heading", { name: "Billing" });
    const term = within(heading).getByRole("button", { name: "Billing" });
    fireEvent.click(term);
    expect(screen.getByText("How we collect payment.")).toBeTruthy();
    expect(document.querySelector("button button")).toBeNull();
  });

  it("explains a term once when two texts are the same", () => {
    const text = "A held booking keeps its price.";
    const terms = [{ term: "held booking", meaning: "Not paid yet." }];
    const [first, second] = answer.outcomes;
    const changed = {
      ...answer,
      terms,
      sections: [{ title: "Billing", text }, answer.sections[1]!],
      outcomes: [{ ...first!, explanation: text, how: text }, second!],
    };
    render(<Explanation result={{ ...result, answer: changed }} />);
    const index = screen.getByRole("navigation", { name: "Changes by area" });
    const uses = screen.getAllByRole("button", {
      name: "held booking",
      hidden: true,
    });
    expect(uses).toHaveLength(1);
    expect(index.contains(uses[0]!)).toBe(true);
  });

  it("explains a term outside the folded changes on a phone", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const [first, second] = answer.outcomes;
    const terms = [{ term: "queue", meaning: "Where jobs wait." }];
    const outcomes = [first!, { ...second!, explanation: "A queue is new." }];
    const smaller = [
      { title: "Icon", text: "The queue has an icon.", passage, section: 1 },
    ];
    const changed = { ...answer, terms, outcomes, smaller };
    render(<Explanation result={{ ...result, answer: changed }} />);
    const lists = screen.getByRole("region", { name: "Lists" });
    expect(within(lists).getByRole("button", { name: "queue" })).toBeTruthy();
  });

  it("reads in one piece when a change names no section it has", () => {
    const outcomes = [answer.outcomes[0]!, { ...outcome!, section: 3 }];
    render(
      <Explanation result={{ ...result, answer: { ...answer, outcomes } }} />,
    );
    const main = screen.getByRole("region", { name: "Main changes" });
    expect(within(main).getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText("Shorter wait")).toBeTruthy();
  });

  it("names the change groups it could not explain", () => {
    const unexplained = ["Move the queue"];
    render(
      <Explanation
        result={{ ...result, answer: { ...answer, unexplained } }}
      />,
    );
    expect(
      screen.getByText("1 change group could not be explained"),
    ).toBeTruthy();
    expect(screen.getByText("Move the queue")).toBeTruthy();
  });
});

it("toggles snippets and recovers when code is unavailable", () => {
  render(<Explanation result={result} />);
  expect(screen.queryByText("poll();")).toBeNull();
  const all = screen.getByRole("switch", {
    name: "Show snippets",
    checked: false,
  });
  fireEvent.click(all);
  expect(all.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("poll();")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Snippet", expanded: true }),
  );
  expect(screen.queryByText("poll();")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "View code" }));
  expect(screen.getByText(/could not be matched/)).toBeTruthy();
  expect(screen.getByText("poll();")).toBeTruthy();
});

it("releases linked context on result changes and removal", () => {
  const display = vi.fn();
  const { rerender, unmount } = render(
    <Explanation
      result={result}
      onDisplay={display}
      summary={`${result.answer.headline} ${result.answer.summary}`}
    />,
  );
  expect(display).toHaveBeenLastCalledWith(result);
  const next = { ...result, id: "999" };
  rerender(
    <Explanation result={next} onDisplay={display} summary="Another change." />,
  );
  expect(display).toHaveBeenLastCalledWith(next);
  unmount();
  expect(display).toHaveBeenLastCalledWith(undefined);
});

it("keeps a linked warning visible when snippets are closed", () => {
  render(
    <Explanation
      result={result}
      renderWarnings={(id) => <span>Check {id}</span>}
    />,
  );
  expect(screen.getByText("Check 1")).toBeTruthy();
  expect(screen.queryByText("poll();")).toBeNull();
});
