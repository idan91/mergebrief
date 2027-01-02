// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseCompiledRules,
  compileStylesheet,
  readDeclarations,
  FORCED_COLORS_MEDIA,
} from "@web/test/compiled-css";
import { buildHighlightSnapshot, fitHighlights } from "brief-core/highlights";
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

it("names the files it did not read, and nothing without any", () => {
  const answer = { ...result.answer, shortened: ["meta/snapshot.json"] };
  const { rerender } = render(<Explanation result={{ ...result, answer }} />);
  expect(screen.getByText("meta/snapshot.json")).toBeTruthy();
  rerender(<Explanation result={result} />);
  expect(screen.queryByText(/not read/)).toBeNull();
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

  it("points to highlighted text inside folded details on phones", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const span = {
      comparison: "review" as const,
      baseline: "c".repeat(40),
      head: result.headSha,
      base: result.baseSha,
      headIndex: result.headIndex,
      previousBase: result.baseSha,
    };
    const [first, ...rest] = answer.outcomes;
    const outcomes = [{ ...first!, how: "It retries." }, ...rest];
    const current = { ...result, answer: { ...answer, outcomes } };
    const snapshot = buildHighlightSnapshot(
      { result: current, previousBase: span.previousBase },
      span,
      { foldsSmaller: true },
    )!;
    const effects = [
      { support: [{ side: "new" as const, chunkId: "c1", line: 4 }] },
    ];
    const stored = fitHighlights(snapshot, effects, [
      {
        point: "p0",
        field: "how",
        scope: "inline",
        quote: "retries",
        effect: 1,
      },
      {
        point: "s0",
        field: "text",
        scope: "inline",
        quote: "seconds",
        effect: 1,
      },
    ])!;
    render(
      <Explanation result={current} highlights={{ span, effects, stored }} />,
    );
    const controls = screen.getAllByRole("button", {
      name: /Highlights inside/,
    });
    expect(controls).toHaveLength(2);
    expect(
      snapshot.fields.find(
        (item) => item.point === "s0" && item.field === "text",
      )?.visible,
    ).toBe(false);
    for (const control of controls) {
      fireEvent.click(control);
    }
    expect(screen.queryByText("Highlights inside")).toBeNull();
    expect(screen.getByText("retries").closest("[hidden]")).toBeNull();
    expect(screen.getByText("seconds").closest("[hidden]")).toBeNull();
  });

  it("marks a whole area once and preserves inline code and terms", () => {
    const span = {
      comparison: "review" as const,
      baseline: "c".repeat(40),
      head: result.headSha,
      base: result.baseSha,
      headIndex: result.headIndex,
      previousBase: result.baseSha,
    };
    const text = "The queue waits `2s` before retrying.";
    const current = {
      ...result,
      answer: {
        ...answer,
        terms: [{ term: "queue", meaning: "Waiting jobs." }],
        smaller: [{ ...answer.smaller[0]!, text }],
      },
    };
    const snapshot = buildHighlightSnapshot(
      { result: current, previousBase: span.previousBase },
      span,
    )!;
    const effects = [
      { support: [{ side: "new" as const, chunkId: "c1", line: 4 }] },
    ];
    const stored = fitHighlights(snapshot, effects, [
      {
        point: "g0",
        field: "title",
        scope: "part",
        quote: "Billing",
        effect: 1,
      },
      {
        point: "s0",
        field: "text",
        scope: "inline",
        quote: "queue waits `2s`",
        effect: 1,
      },
    ])!;
    const highlights = { span, stored, effects };
    const { container, rerender } = render(
      <Explanation result={current} highlights={highlights} />,
    );
    const title = screen.getByRole("heading", { name: "Billing" });
    expect(title.querySelector("mark")?.textContent).toBe("Billing");
    expect(container.querySelector("nav mark")).toBeNull();
    expect(container.querySelector("code mark")?.textContent).toBe("2s");
    expect(
      screen.getByRole("button", { name: "queue" }).querySelector("mark")
        ?.textContent,
    ).toBe("queue");
    rerender(
      <Explanation
        result={{ ...current, id: "replacement" }}
        highlights={highlights}
      />,
    );
    expect(container.querySelector("mark")).toBeNull();
    rerender(
      <Explanation
        result={current}
        highlights={{
          ...highlights,
          effects: [{ support: [{ chunkId: "c1", line: 5, side: "new" }] }],
        }}
      />,
    );
    expect(container.querySelector("mark")).toBeNull();
  });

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

it.each(["previous", "review"] as const)(
  "marks only the selected %s comparison",
  (comparison) => {
    const span = {
      comparison,
      baseline: "c".repeat(40),
      head: result.headSha,
      base: result.baseSha,
      headIndex: result.headIndex,
      previousBase: result.baseSha,
    };
    const snapshot = buildHighlightSnapshot(
      { result, previousBase: span.previousBase },
      span,
    )!;
    const effects = [
      { support: [{ side: "new" as const, chunkId: "c1", line: 4 }] },
    ];
    const proposal = {
      effect: 1,
      point: "p0",
      field: "explanation" as const,
      scope: "inline" as const,
      quote: "sooner",
    };
    const stored = fitHighlights(snapshot, effects, [proposal])!;
    const highlights = { span, effects, stored };
    const { container, rerender } = render(
      <Explanation result={result} highlights={highlights} />,
    );
    expect(container.querySelector("mark")?.textContent).toBe("sooner");
    expect(
      container.querySelector("mark")?.hasAttribute("data-revision-highlight"),
    ).toBe(true);
    expect(
      container.querySelector("mark")?.getAttribute("data-start-label"),
    ).toBe("Changed:");
    expect(
      container.querySelector("mark")?.getAttribute("data-end-label"),
    ).toBe("end of change.");
    expect(screen.getByText(/^Highlights show/).textContent).toContain(
      comparison === "previous" ? "previous brief" : "your last review",
    );
    const title = fitHighlights(snapshot, effects, [
      { ...proposal, quote: "Refresh", field: "title", scope: "outcome" },
    ])!;
    rerender(
      <Explanation
        result={result}
        highlights={{ ...highlights, stored: title }}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Refresh" }).querySelector("mark")
        ?.textContent,
    ).toBe("Refresh");
    rerender(
      <Explanation
        result={result}
        highlights={{ ...highlights, span: { ...span, baseline: "different" } }}
      />,
    );
    expect(container.querySelector("mark")).toBeNull();
    rerender(
      <Explanation
        result={{ ...result, current: false }}
        highlights={highlights}
      />,
    );
    expect(container.querySelector("mark")).toBeNull();
    rerender(<Explanation result={result} />);
    expect(screen.queryByText(/^Highlights show/)).toBeNull();
  },
);

it("keeps the revision treatment off ordinary whole-PR comparison marks", () => {
  const path = join(
    dirname(fileURLToPath(import.meta.url)),
    "Explanation.module.scss",
  );
  const rules = parseCompiledRules(compileStylesheet(path));
  const selector = ".explanation mark[data-revision-highlight]";
  expect(readDeclarations(rules, ".explanation mark").size).toBe(0);
  expect(
    readDeclarations(rules, ".explanation mark", FORCED_COLORS_MEDIA).size,
  ).toBe(0);
  expect(readDeclarations(rules, selector).get("background-color")).toBe(
    "var(--color-revision-fill)",
  );
  expect(
    readDeclarations(rules, selector, FORCED_COLORS_MEDIA).get(
      "text-decoration",
    ),
  ).toBe("underline");
});

it("speaks the start and the end of a highlight without showing either", () => {
  const path = join(
    dirname(fileURLToPath(import.meta.url)),
    "Explanation.module.scss",
  );
  const rules = parseCompiledRules(compileStylesheet(path));
  const mark = ".explanation mark[data-revision-highlight]";
  const start = readDeclarations(rules, `${mark}[data-start-label]::before`);
  const end = readDeclarations(rules, `${mark}[data-end-label]::after`);
  expect(start.get("content")).toBe('attr(data-start-label) " "');
  expect(end.get("content")).toBe('" " attr(data-end-label) " "');
  expect(start.get("clip-path")).toBe("inset(50%)");
  expect(end.get("clip-path")).toBe("inset(50%)");
});
