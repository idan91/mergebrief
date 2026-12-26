import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  CombinedVisualKinds,
  type CombinedOutcome,
  type CombinedPassage,
} from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { TermText } from "../TermText";
import type { TermUses } from "../TermText/types";
import { OutcomeEvidence } from "./OutcomeEvidence";
import { OutcomeVisual } from "./OutcomeVisual";
import styles from "./CombinedOutcome.module.scss";

export interface CombinedOutcomeViewProps {
  headingId?: string;
  outcome: CombinedOutcome;
  terms?: TermUses | undefined;
  expanded: boolean;
  onToggle: () => void;
  onOpenCode: (passage: CombinedPassage) => boolean | void;
  hasDraft?: ((passage: CombinedPassage) => boolean) | undefined;
  /** The author's own pictures, drawn across the full width. */
  pictures?: ReactNode;
  warnings?: ReactNode;
  save?: ReactNode;
}

export function CombinedOutcomeView({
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
}: CombinedOutcomeViewProps) {
  const { t } = useTranslation();
  const { visual } = outcome;
  const fallback = useId();
  const heading = headingId ?? fallback;
  const evidenceKey = `${outcome.first.ref}:${outcome.id}`;

  return (
    <article className={styles["outcome"]} aria-labelledby={heading}>
      <div className={styles["row"]}>
        <div className={styles["answer"]}>
          <h3 id={heading} tabIndex={-1}>
            <InlineCodeText text={outcome.title} />
          </h3>
          <p>
            <TermText text={outcome.explanation} uses={terms} />
          </p>
          {outcome.how ? (
            <p>
              <strong>{t("brief.outcome.how")}</strong>{" "}
              <TermText text={outcome.how} uses={terms} />
            </p>
          ) : null}
          <OutcomeEvidence
            warnings={warnings}
            save={save}
            key={evidenceKey}
            headingId={heading}
            outcome={outcome}
            expanded={expanded}
            hasDraft={hasDraft}
            onToggle={onToggle}
            onOpenCode={onOpenCode}
          />
        </div>
        {visual && visual.kind !== CombinedVisualKinds.PICTURES ? (
          <OutcomeVisual key={evidenceKey} visual={visual} />
        ) : null}
      </div>
      {pictures}
    </article>
  );
}
