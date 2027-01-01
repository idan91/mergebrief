import { useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { TermHighlightContext, type TermHighlight } from "./highlights";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { splitInlineCode } from "brief-core/inline-code";
import { DefinedTerm } from "./DefinedTerm";
import type { TermField, TermSegment, TermSource, TermUses } from "./types";
import { splitTerms } from "./utils";

/** A code span's text starts past its opening backtick, which the page never shows. */
const CODE_DELIMITER_LENGTH = 1;

export interface TermTextProps<Field extends TermField> {
  source: TermSource<Field>;
  field: Field;
  uses?: TermUses | undefined;
}

/** Plain model text whose marked terms open their meaning. */
export function TermText<Field extends TermField>({
  source,
  field,
  uses,
}: TermTextProps<Field>) {
  const { t } = useTranslation();
  const terms = uses?.get(source)?.[field] ?? [];
  const segments = splitTerms(source[field] ?? "", terms);
  const shownSpans = listShownTextSpans(segments);
  const ranges = useContext(TermHighlightContext)
    .get(source)
    ?.filter((range) => range.field === field)
    .flatMap((range) => fitHighlight(range, shownSpans))
    .toSorted((left, right) => left.start - right.start);
  const spoken: HighlightLabels = {
    start: t("brief.changes.highlightStart"),
    end: t("brief.changes.highlightEnd"),
  };
  return segments.map(({ offset, text: part, term }) =>
    term ? (
      <DefinedTerm key={offset} meaning={term.meaning}>
        {markText(part, offset, ranges, spoken)}
      </DefinedTerm>
    ) : (
      <InlineCodeText
        key={offset}
        text={part}
        renderText={
          ranges?.length
            ? (text, start) => markText(text, start + offset, ranges, spoken)
            : undefined
        }
      />
    ),
  );
}

/** What a screen reader says where a revision highlight starts and ends. */
interface HighlightLabels {
  start: string;
  end: string;
}

/** A stretch of the source text the page shows in one piece: a term, a code span's text, or the prose between. */
interface ShownTextSpan {
  start: number;
  end: number;
}

function listShownTextSpans(segments: readonly TermSegment[]): ShownTextSpan[] {
  return segments.flatMap((segment) =>
    segment.term
      ? [{ start: segment.offset, end: segment.offset + segment.text.length }]
      : listProseSpans(segment),
  );
}

function listProseSpans({ offset, text }: TermSegment): ShownTextSpan[] {
  return splitInlineCode(text).map((piece) => {
    const hiddenLength = piece.code ? CODE_DELIMITER_LENGTH : 0;
    const start = offset + piece.offset + hiddenLength;
    return { start, end: start + piece.text.length };
  });
}

function isSpanInHighlight(span: ShownTextSpan, range: TermHighlight): boolean {
  const overlaps = span.start < range.end && range.start < span.end;
  return overlaps;
}

/**
 * The highlight cut to its first and last shown characters, so one that starts
 * or ends on a code span's backtick still opens and closes on text the page
 * shows. None when it covers no shown text.
 */
function fitHighlight(
  range: TermHighlight,
  spans: readonly ShownTextSpan[],
): TermHighlight[] {
  const covered = spans.filter((span) => isSpanInHighlight(span, range));
  const first = covered[0];
  const last = covered.at(-1);
  if (first === undefined || last === undefined) {
    return [];
  }
  const start = Math.max(range.start, first.start);
  const end = Math.min(range.end, last.end);
  return [{ ...range, start, end }];
}

function markText(
  text: string,
  offset: number,
  ranges: readonly TermHighlight[] | undefined,
  spoken: HighlightLabels,
): ReactNode {
  if (!ranges?.length) {
    return text;
  }
  const pieces: ReactNode[] = [];
  let cursor = 0;
  for (const range of ranges) {
    const start = Math.max(0, range.start - offset);
    const end = Math.min(text.length, range.end - offset);
    if (start >= end) {
      continue;
    }
    const startsHere = range.start >= offset;
    const endsHere = range.end <= offset + text.length;
    const startLabel = startsHere ? spoken.start : undefined;
    const endLabel = endsHere ? spoken.end : undefined;
    pieces.push(
      text.slice(cursor, start),
      <mark
        key={start}
        data-end-label={endLabel}
        data-revision-highlight=""
        data-start-label={startLabel}
      >
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }
  pieces.push(text.slice(cursor));
  return pieces;
}
