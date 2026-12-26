import { InlineCodeText } from "@web/components/InlineCodeText";
import { DefinedTerm } from "./DefinedTerm";
import type { TermUses } from "./types";
import { splitTerms } from "./utils";

export interface TermTextProps {
  text: string;
  uses?: TermUses | undefined;
}

/** Plain model text whose marked terms open their meaning. */
export function TermText({ text, uses }: TermTextProps) {
  const segments = splitTerms(text, uses?.get(text) ?? []);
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
