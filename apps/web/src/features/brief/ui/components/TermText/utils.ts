import type {
  ExplanationAnswer,
  ExplanationSection,
  ExplanationTerm,
} from "types/explanation";

import { splitInlineCode } from "@web/components/InlineCodeText/utils";
import type { TermSegment, TermUses } from "./types";

const REGEXP_SYNTAX = /[\\^$.*+?()[\]{}|]/g;

/** Finds the whole word, or its plural, in prose; code is not prose. */
function findTerm(
  text: string,
  { term }: ExplanationTerm,
): TermRange | undefined {
  const escaped = term.replace(REGEXP_SYNTAX, String.raw`\$&`);
  const pattern = new RegExp(
    String.raw`(?<![\p{L}\p{N}_-])${escaped}s?(?![\p{L}\p{N}_-])`,
    "iu",
  );
  for (const segment of splitInlineCode(text)) {
    const match = segment.code ? undefined : pattern.exec(segment.text);
    if (match) {
      const start = segment.offset + match.index;
      return { start, end: start + match[0].length };
    }
  }
  return undefined;
}

interface TermRange {
  start: number;
  end: number;
}

interface PlacedTerm extends TermRange {
  term: ExplanationTerm;
}

/** The first use of each term, in reading order. Where two overlap, the longer one stays. */
function placeTerms(
  text: string,
  terms: readonly ExplanationTerm[],
): readonly PlacedTerm[] {
  const placed: PlacedTerm[] = [];
  const longestFirst = terms.toSorted((a, b) => b.term.length - a.term.length);
  for (const term of longestFirst) {
    const range = findTerm(text, term);
    const clear =
      range &&
      placed.every(
        ({ start, end }) => range.end <= start || end <= range.start,
      );
    if (clear) {
      placed.push({ ...range, term });
    }
  }
  return placed.toSorted((a, b) => a.start - b.start);
}

export function splitTerms(
  text: string,
  terms: readonly ExplanationTerm[],
): readonly TermSegment[] {
  const segments: TermSegment[] = [];
  let cursor = 0;
  for (const { start, end, term } of placeTerms(text, terms)) {
    if (start > cursor) {
      segments.push({ offset: cursor, text: text.slice(cursor, start) });
    }
    segments.push({ offset: start, text: text.slice(start, end), term });
    cursor = end;
  }
  if (cursor < text.length) {
    segments.push({ offset: cursor, text: text.slice(cursor) });
  }
  return segments;
}

type SectionTexts = Pick<ExplanationSection, "text"> &
  Pick<ExplanationAnswer, "outcomes" | "smaller">;

interface TermPlaces {
  /** Their texts come before the changes of the first. */
  readonly sections?: readonly SectionTexts[] | undefined;
  /** A phone folds the smaller changes. */
  readonly foldsSmaller?: boolean | undefined;
}

/** Each term once, in the first text that uses it. Folded text comes last, so a word on screen keeps its meaning. */
export function locateTerms(
  answer: ExplanationAnswer,
  { sections, foldsSmaller = false }: TermPlaces = {},
): TermUses {
  const { terms = [], area, why, check } = answer;
  const changes = (sections ?? [answer]).map(({ outcomes, smaller = [] }) => ({
    main: outcomes.map((outcome) => outcome.explanation),
    smaller: smaller.map((change) => change.text),
    how: outcomes.map((outcome) => outcome.how),
  }));
  const shown = foldsSmaller
    ? [
        ...changes.flatMap(({ main }) => main),
        ...changes.flatMap(({ smaller }) => smaller),
      ]
    : changes.flatMap(({ main, smaller }) => [...main, ...smaller]);

  const texts = [
    area,
    why,
    check?.text,
    ...(sections ?? []).map((section) => section.text),
    ...shown,
    ...changes.flatMap(({ how }) => how),
  ];

  const uses = new Map<string, readonly ExplanationTerm[]>();
  let waiting = terms;
  for (const text of texts) {
    const found = text ? placeTerms(text, waiting).map(({ term }) => term) : [];
    if (text && found.length) {
      uses.set(text, found);
      waiting = waiting.filter((term) => !found.includes(term));
    }
  }
  return uses;
}
