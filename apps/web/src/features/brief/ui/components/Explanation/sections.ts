import type {
  ExplanationAnswer,
  ExplanationOutcome,
  ExplanationSection,
  ExplanationSmallerChange,
} from "types/explanation";

/** One area of a large pull request, with the changes it holds. */
export interface ExplanationSectionView extends ExplanationSection {
  /** Its place in the answer, from one. */
  readonly number: number;
  readonly outcomes: readonly ExplanationOutcome[];
  readonly smaller: readonly ExplanationSmallerChange[];
}

/** Undefined for an answer in one piece, or when a change names no section it has: it then reads in one piece, so nothing is lost. */
export function listSections({
  sections,
  outcomes,
  smaller = [],
}: Pick<ExplanationAnswer, "sections" | "outcomes" | "smaller">):
  | readonly ExplanationSectionView[]
  | undefined {
  if (!sections) {
    return undefined;
  }
  const placed = [...outcomes, ...smaller].every(
    ({ section }) => section !== undefined && section <= sections.length,
  );
  if (!placed) {
    return undefined;
  }
  const views = sections.map(
    ({ title, text }, index): ExplanationSectionView => {
      const number = index + 1;
      return {
        number,
        title,
        text,
        outcomes: outcomes.filter(({ section }) => section === number),
        smaller: smaller.filter(({ section }) => section === number),
      };
    },
  );
  return views.filter((view) => view.outcomes.length || view.smaller.length);
}
