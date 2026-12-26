import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedOutcome, CombinedPassage } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { OutcomeEvidence } from "./OutcomeEvidence";
import { OutcomeVisual } from "./OutcomeVisual";
import styles from "./CombinedOutcome.module.scss";

export interface CombinedOutcomeViewProps {
  headingId?: string;
  outcome: CombinedOutcome;
  expanded: boolean;
  onToggle: () => void;
  onOpenCode: (passage: CombinedPassage) => boolean | void;
  hasDraft?: ((passage: CombinedPassage) => boolean) | undefined;
  warnings?: ReactNode;
  planActions?: ReactNode;
}

export function CombinedOutcomeView({
  headingId,
  outcome,
  expanded,
  onToggle,
  hasDraft,
  onOpenCode,
  warnings,
  planActions,
}: CombinedOutcomeViewProps) {
  const { t } = useTranslation();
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
            <InlineCodeText text={outcome.explanation} />
          </p>
          {outcome.how ? (
            <p>
              <strong>{t("brief.outcome.how")}</strong>{" "}
              <InlineCodeText text={outcome.how} />
            </p>
          ) : null}
          <OutcomeEvidence
            warnings={warnings}
            planActions={planActions}
            key={evidenceKey}
            headingId={heading}
            outcome={outcome}
            expanded={expanded}
            hasDraft={hasDraft}
            onToggle={onToggle}
            onOpenCode={onOpenCode}
          />
        </div>
        {outcome.visual ? (
          <OutcomeVisual key={evidenceKey} visual={outcome.visual} />
        ) : null}
      </div>
    </article>
  );
}
