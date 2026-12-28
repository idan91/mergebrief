import { useId, type ReactNode } from "react";
import {
  ExplanationVisualKinds,
  type ExplanationOutcome,
  type ExplanationPassage,
} from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { TermText } from "../TermText";
import type { TermUses } from "../TermText/types";
import { OutcomeEvidence } from "./OutcomeEvidence";
import { OutcomeVisual } from "./OutcomeVisual";
import styles from "./ExplanationOutcome.module.scss";

export interface ExplanationOutcomeViewProps {
  headingId?: string;
  outcome: ExplanationOutcome;
  terms?: TermUses | undefined;
  expanded: boolean;
  onToggle: () => void;
  onOpenCode: (passage: ExplanationPassage) => boolean | void;
  hasDraft?: ((passage: ExplanationPassage) => boolean) | undefined;
  /** The author's own pictures, drawn across the full width. */
  pictures?: ReactNode;
  warnings?: ReactNode;
  save?: ReactNode;
}

export function ExplanationOutcomeView({
  headingId,
  outcome,
  terms,
  expanded,
  onToggle,
  hasDraft,
  onOpenCode,
  pictures,
  warnings,
  save,
}: ExplanationOutcomeViewProps) {
  const { visual } = outcome;
  const fallback = useId();
  const heading = headingId ?? fallback;
  const evidenceKey = `${outcome.first.ref}:${outcome.id}`;

  return (
    <article className={styles["outcome"]} aria-labelledby={heading}>
      <div className={styles["row"]}>
        <div className={styles["answer"]}>
          <h4 id={heading} tabIndex={-1}>
            <InlineCodeText text={outcome.title} />
          </h4>
          <p>
            <TermText source={outcome} field="explanation" uses={terms} />
          </p>
          <OutcomeEvidence
            warnings={warnings}
            save={save}
            key={evidenceKey}
            headingId={heading}
            outcome={outcome}
            terms={terms}
            expanded={expanded}
            hasDraft={hasDraft}
            onToggle={onToggle}
            onOpenCode={onOpenCode}
          />
        </div>
        {visual && visual.kind !== ExplanationVisualKinds.PICTURES ? (
          <OutcomeVisual key={evidenceKey} visual={visual} />
        ) : null}
      </div>
      {pictures}
    </article>
  );
}
