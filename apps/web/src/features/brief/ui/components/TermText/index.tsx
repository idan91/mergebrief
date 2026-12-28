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
  const terms = uses?.get(source)?.[field] ?? [];
  const segments = splitTerms(source[field] ?? "", terms);
  return segments.map(({ offset, text: part, term }) =>
    term ? (
      <DefinedTerm key={offset} meaning={term.meaning}>
        {part}
      </DefinedTerm>
    ) : (
      <InlineCodeText key={offset} text={part} />
    ),
  );
}
