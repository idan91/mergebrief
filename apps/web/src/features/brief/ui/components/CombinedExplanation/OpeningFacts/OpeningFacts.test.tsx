// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  Specificities,
  type IntentCheck,
  type IntentItem,
} from "brief-core/types";

import { OpeningFacts } from ".";

function makeItems(count: number, change: Partial<IntentItem> = {}) {
  return Array.from({ length: count }, (_, index) => ({
    intent: `goal ${index}`,
    quote: "",
    sourceUrl: "",
    groupIds: [],
    acknowledged: false,
    ...change,
  }));
}

function makeIntentCheck(change: Partial<IntentCheck>): IntentCheck {
  return {
    ticketUrls: [],
    ticketTitles: [],
    specificity: Specificities.PRECISE,
    scopeNote: "",
    accomplished: [],
    maskedFixes: [],
    deviations: [],
    statedButMissing: [],
    doneButUnstated: [],
    ...change,
  };
}

function readFacts() {
  return screen
    .queryAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
}

describe("OpeningFacts", () => {
  it("lists every fact in one order", () => {
    const intentCheck = makeIntentCheck({
      accomplished: makeItems(5),
      doneButUnstated: makeItems(2),
    });
    render(
      <OpeningFacts
        answer={{
          type: "bug-fix",
          area: "Uploads: where `files` wait.",
          why: "People lost files.",
          check: { text: "A full disk still refuses." },
        }}
        intentCheck={intentCheck}
        onShowIntentCheck={vi.fn()}
      />,
    );
    expect(readFacts()).toEqual([
      ["Type", "Bug fix"],
      ["Area", "Uploads: where files wait."],
      ["Why", "People lost files."],
      ["Check first", "A full disk still refuses. "],
      [
        "Goals",
        "All 5 stated goals are met. 2 changes weren’t mentioned in the description. See Intent check",
      ],
    ]);
  });

  it.each<[string, Partial<IntentCheck>, string]>([
    ["one met goal", { accomplished: makeItems(1) }, "1 stated goal is met."],
    [
      "one missed goal",
      { statedButMissing: makeItems(1) },
      "0 of 1 stated goal is met.",
    ],
    [
      "missing, opposed, masked and reversed goals",
      {
        accomplished: makeItems(1),
        statedButMissing: makeItems(1),
        maskedFixes: makeItems(1),
        deviations: [...makeItems(1), ...makeItems(1, { acknowledged: true })],
      },
      "1 of 5 stated goals are met.",
    ],
    [
      "one change nobody stated",
      { doneButUnstated: makeItems(1) },
      "1 change wasn’t mentioned in the description.",
    ],
  ])("counts %s", (_reason, change, expected) => {
    render(<OpeningFacts answer={{}} intentCheck={makeIntentCheck(change)} />);
    expect(readFacts()).toEqual([["Goals", `${expected} `]]);
  });

  it.each<[string, IntentCheck | undefined]>([
    ["the brief has no intent check", undefined],
    ["the check found nothing", makeIntentCheck({})],
    [
      "the check is unavailable",
      makeIntentCheck({
        specificity: Specificities.BROAD,
        accomplished: makeItems(1),
      }),
    ],
  ])("shows nothing when %s", (_reason, intentCheck) => {
    const { container } = render(
      <OpeningFacts answer={{}} intentCheck={intentCheck} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("says so when the pull request gives no reason", () => {
    render(<OpeningFacts answer={{ area: "Uploads" }} />);
    expect(readFacts()).toEqual([
      ["Area", "Uploads"],
      ["Why", "The description doesn’t say why."],
    ]);
  });

  it("asks for focus only when the link is used from the keyboard", () => {
    const show = vi.fn();
    const intentCheck = makeIntentCheck({ accomplished: makeItems(1) });
    render(
      <OpeningFacts
        answer={{}}
        intentCheck={intentCheck}
        onShowIntentCheck={show}
      />,
    );
    const link = screen.getByRole("button", { name: "See Intent check" });
    fireEvent.click(link, { detail: 1 });
    expect(show).toHaveBeenLastCalledWith(false);
    fireEvent.click(link, { detail: 0 });
    expect(show).toHaveBeenLastCalledWith(true);
  });
});
