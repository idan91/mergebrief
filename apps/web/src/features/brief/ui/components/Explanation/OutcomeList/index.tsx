import type { ReactNode } from "react";
import {
  ExplanationVisualKinds,
  type ExplanationOutcome,
  type ExplanationPassage,
  type PicturesVisual,
} from "types/explanation";

import { ExplanationOutcomeView } from "../../ExplanationOutcome";
import type { TermUses } from "../../TermText/types";
import type { SnippetToggles } from "../useSnippets";
import { buildHeadingId } from "../utils";
import styles from "./OutcomeList.module.scss";

/** What the page around an explanation adds to each of its outcomes. */
export interface ExplanationOutcomeSlots {
  renderSave?: ((id: string, headingId: string) => ReactNode) | undefined;
  renderWarnings?: ((id: string) => ReactNode) | undefined;
  renderPictures?: ((visual: PicturesVisual) => ReactNode) | undefined;
  hasDraft?: ((passage: ExplanationPassage) => boolean) | undefined;
  onOpen?:
    | ((passage: ExplanationPassage, change: ExplanationOutcome) => boolean)
    | undefined;
}

export interface OutcomeListProps {
  resultId: string;
  outcomes: readonly ExplanationOutcome[];
  terms: TermUses;
  snippets: SnippetToggles;
  slots: ExplanationOutcomeSlots;
}

export function OutcomeList({
  resultId,
  outcomes,
  terms,
  snippets,
  slots,
}: OutcomeListProps) {
  const { renderSave, renderWarnings, renderPictures, hasDraft, onOpen } =
    slots;

  return (
    <div className={styles["outcomes"]}>
      {outcomes.map((outcome) => {
        const headingId = buildHeadingId(resultId, outcome.id);
        const { visual } = outcome;
        const pictures =
          visual?.kind === ExplanationVisualKinds.PICTURES
            ? renderPictures?.(visual)
            : undefined;
        return (
          <ExplanationOutcomeView
            key={outcome.id}
            headingId={headingId}
            outcome={outcome}
            terms={terms}
            pictures={pictures}
            expanded={snippets.expanded.has(outcome.id)}
            onToggle={() => snippets.toggle(outcome.id)}
            hasDraft={hasDraft}
            save={renderSave?.(outcome.id, headingId)}
            warnings={renderWarnings?.(outcome.id)}
            onOpenCode={(passage) => onOpen?.(passage, outcome) ?? false}
          />
        );
      })}
    </div>
  );
}
