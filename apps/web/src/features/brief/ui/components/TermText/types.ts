import type { ExplanationTerm } from "types/explanation";

/** The terms to explain in each text, keyed by the text. */
export type TermUses = ReadonlyMap<string, readonly ExplanationTerm[]>;

export interface TermSegment {
  /** Where it starts in the source text; unique within one text. */
  offset: number;
  text: string;
  term?: ExplanationTerm;
}
