import type { ExplanationSmallerChange } from "types/explanation";

import { TermText } from "../../TermText";
import type { TermUses } from "../../TermText/types";
import { OutcomeList, type ExplanationOutcomeSlots } from "../OutcomeList";
import { SectionHeading } from "../../SectionHeading";
import { SmallerChanges } from "../SmallerChanges";
import type { ExplanationSectionView } from "../sections";
import type { SnippetToggles } from "../../../hooks/useSnippets";
import { buildSectionId } from "../utils";
import styles from "./AnswerSection.module.scss";

export interface AnswerSectionProps {
  resultId: string;
  section: ExplanationSectionView;
  terms: TermUses;
  snippets: SnippetToggles;
  slots: ExplanationOutcomeSlots;
  /** Whether the code was found. */
  onOpenSmaller: (change: ExplanationSmallerChange) => boolean;
}

export function AnswerSection({
  resultId,
  section,
  terms,
  snippets,
  slots,
  onOpenSmaller,
}: AnswerSectionProps) {
  const { number, outcomes, smaller } = section;
  const title = <TermText source={section} field="title" uses={terms} />;
  const headingId = buildSectionId(resultId, number);
  const count = outcomes.length + smaller.length;

  return (
    <section className={styles["section"]} aria-labelledby={headingId}>
      <SectionHeading id={headingId} title={title} count={count} />
      {outcomes.length ? (
        <OutcomeList
          resultId={resultId}
          outcomes={outcomes}
          terms={terms}
          snippets={snippets}
          slots={slots}
        />
      ) : null}
      {smaller.length ? (
        <SmallerChanges
          nested
          changes={smaller}
          terms={terms}
          onOpenCode={onOpenSmaller}
        />
      ) : null}
    </section>
  );
}
