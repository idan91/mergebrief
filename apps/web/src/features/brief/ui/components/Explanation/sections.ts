import type {
  ExplanationAnswer,
  ExplanationOutcome,
  ExplanationSection,
  ExplanationSmallerChange,
} from "types/explanation";

export interface ExplanationSectionView extends ExplanationSection {
  /** Its place in the answer, from one. */
  readonly number: number;
  readonly outcomes: readonly ExplanationOutcome[];
  readonly smaller: readonly ExplanationSmallerChange[];
}

/** Fall back to the whole answer if grouping would hide a change. */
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
  const placed = [...outcomes, ...smaller].every(({ section }) => {
    const hasSection = section !== undefined && section <= sections.length;
    return hasSection;
  });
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
  const populated = views.filter((view) => {
    const hasChanges = view.outcomes.length > 0 || view.smaller.length > 0;
    return hasChanges;
  });
  return populated;
}
