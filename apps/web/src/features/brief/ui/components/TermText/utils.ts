import type {
  ExplanationAnswer,
  ExplanationSection,
  ExplanationTerm,
} from "types/explanation";

import { splitInlineCode } from "@web/components/InlineCodeText/utils";
import type { TermField, TermSegment, TermSource, TermUses } from "./types";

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

type SectionTexts = Pick<ExplanationSection, "title" | "text"> &
  Pick<ExplanationAnswer, "outcomes" | "smaller">;

interface TermPlaces {
  /** Their texts come before the changes of the first. */
  readonly sections?: readonly SectionTexts[] | undefined;
  /** A phone folds the smaller changes. */
  readonly foldsSmaller?: boolean | undefined;
}

interface TermPlace {
  readonly source: TermSource;
  readonly field: TermField;
}

function placeField(
  sources: readonly TermSource[],
  field: TermField,
): readonly TermPlace[] {
  return sources.map((source) => ({ source, field }));
}

/** Every text that can explain a term, in the order they are read. Folded text comes last, so a word on screen keeps its meaning. */
function listPlaces(
  answer: ExplanationAnswer,
  { sections, foldsSmaller = false }: TermPlaces,
): readonly TermPlace[] {
  const changes = (sections ?? [answer]).map((source) => {
    const { outcomes, smaller = [] } = source;
    const headings = "title" in source ? [source] : [];
    return {
      main: [
        ...placeField(headings, "title"),
        ...placeField(outcomes, "explanation"),
      ],
      smaller: placeField(smaller, "text"),
      how: placeField(outcomes, "how"),
    };
  });
  const shown = foldsSmaller
    ? [
        ...changes.flatMap(({ main }) => main),
        ...changes.flatMap(({ smaller }) => smaller),
      ]
    : changes.flatMap(({ main, smaller }) => [...main, ...smaller]);

  return [
    { source: answer, field: "area" },
    { source: answer, field: "why" },
    ...placeField(answer.check ? [answer.check] : [], "text"),
    ...placeField(sections ?? [], "text"),
    ...shown,
    ...changes.flatMap(({ how }) => how),
    { source: answer, field: "headline" },
  ];
}

/** Each term once, in the first text that uses it. */
export function locateTerms(
  answer: ExplanationAnswer,
  places: TermPlaces = {},
): TermUses {
  const uses = new Map<
    TermSource,
    Partial<Record<TermField, readonly ExplanationTerm[]>>
  >();
  let waiting = answer.terms ?? [];
  for (const { source, field } of listPlaces(answer, places)) {
    const placed = placeTerms(source[field] ?? "", waiting);
    if (placed.length) {
      const found = placed.map(({ term }) => term);
      uses.set(source, { ...uses.get(source), [field]: found });
      waiting = waiting.filter((term) => !found.includes(term));
    }
  }
  return uses;
}
