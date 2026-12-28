import type { ExplanationTerm } from "types/explanation";

/** The texts of an answer, a section or a change that can explain a term. */
export type TermField =
  | "area"
  | "why"
  | "title"
  | "headline"
  | "text"
  | "explanation"
  | "how";

/** What holds such a text. */
export type TermSource<Field extends TermField = TermField> = {
  readonly [Name in Field]?: string | undefined;
};

/** The terms to explain in each text, by what holds it: two may read the same. */
export type TermUses = ReadonlyMap<
  TermSource,
  Readonly<Partial<Record<TermField, readonly ExplanationTerm[]>>>
>;

export interface TermSegment {
  /** Where it starts in the source text; unique within one text. */
  offset: number;
  text: string;
  term?: ExplanationTerm;
}
