import { useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { TermHighlightContext, type TermHighlight } from "./highlights";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { DefinedTerm } from "./DefinedTerm";
import type { TermField, TermSource, TermUses } from "./types";
import { splitTerms } from "./utils";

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
  const ranges = useContext(TermHighlightContext)
    .get(source)
    ?.filter((range) => range.field === field)
    .toSorted((left, right) => left.start - right.start);
  const terms = uses?.get(source)?.[field] ?? [];
  const segments = splitTerms(source[field] ?? "", terms);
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
    pieces.push(
      text.slice(cursor, start),
      <mark
        key={start}
        data-end-label={spoken.end}
        data-revision-highlight=""
        data-start-label={spoken.start}
      >
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }
  pieces.push(text.slice(cursor));
  return pieces;
}
