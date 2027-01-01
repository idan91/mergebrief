// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  TermHighlightContext,
  type TermHighlight,
  type TermHighlights,
} from "./highlights";
import type { TermSource, TermUses } from "./types";
import { TermText } from ".";

const TEXT = "A poll calls `refresh()` sooner.";
const START_LABEL = "Changed:";
const END_LABEL = "end of change.";
const source: TermSource = { explanation: TEXT };
const uses: TermUses = new Map([
  [
    source,
    { explanation: [{ term: "poll", meaning: "Asking again on a timer." }] },
  ],
]);

function buildHighlights(quote: string): TermHighlights {
  const start = TEXT.indexOf(quote);
  const range: TermHighlight = {
    point: "p0",
    field: "explanation",
    scope: "inline",
    effect: 1,
    start,
    end: start + quote.length,
  };
  return new Map([[source, [range]]]);
}

/** The marks of one highlight over `quote`, as the page renders them. */
function renderHighlight(quote: string): HTMLElement[] {
  const highlights = buildHighlights(quote);
  const { container } = render(
    <TermHighlightContext.Provider value={highlights}>
      <p>
        <TermText source={source} field="explanation" uses={uses} />
      </p>
    </TermHighlightContext.Provider>,
  );
  return [...container.querySelectorAll("mark")];
}

function readLabels(
  marks: readonly HTMLElement[],
  attribute: string,
): (string | null)[] {
  return marks.map((mark) => mark.getAttribute(attribute));
}

describe("TermText revision highlight labels", () => {
  it("speaks one start and one end for a range across a term and code", () => {
    const marks = renderHighlight("poll calls `refresh()` sooner");

    expect(marks.map((mark) => mark.textContent)).toEqual([
      "poll",
      " calls ",
      "refresh()",
      " sooner",
    ]);
    expect(readLabels(marks, "data-start-label")).toEqual([
      START_LABEL,
      null,
      null,
      null,
    ]);
    expect(readLabels(marks, "data-end-label")).toEqual([
      null,
      null,
      null,
      END_LABEL,
    ]);
  });

  it("starts and ends on the code when the range is its backticks too", () => {
    const marks = renderHighlight("`refresh()`");

    expect(marks.map((mark) => mark.textContent)).toEqual(["refresh()"]);
    expect(readLabels(marks, "data-start-label")).toEqual([START_LABEL]);
    expect(readLabels(marks, "data-end-label")).toEqual([END_LABEL]);
  });

  it("keeps both labels on a range inside one stretch of prose", () => {
    const marks = renderHighlight("sooner");

    expect(readLabels(marks, "data-start-label")).toEqual([START_LABEL]);
    expect(readLabels(marks, "data-end-label")).toEqual([END_LABEL]);
  });
});
