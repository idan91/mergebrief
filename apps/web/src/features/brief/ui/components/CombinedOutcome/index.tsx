import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedOutcome, CombinedPassage } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { OutcomeDiagram } from "./OutcomeDiagram";
import type { OutcomeComparison, OutcomeRelationship } from "./types";
import { OutcomeEvidence } from "./OutcomeEvidence";
import { OutcomeExample } from "./OutcomeExample";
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
  examples?: readonly OutcomeComparison[];
  /** Only provide a verified relationship with authorised passages at this revision. */
  diagram?: OutcomeRelationship;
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
  examples,
  diagram,
}: CombinedOutcomeViewProps) {
  const { t } = useTranslation();
  const fallback = useId();
  const heading = headingId ?? fallback;
  const evidenceKey = `${outcome.first.ref}:${outcome.id}`;
  const supplementary = examples ?? [];
  const comparisons = outcome.table
    ? [
        { label: t("brief.outcome.original"), table: outcome.table },
        ...supplementary,
      ]
    : supplementary;
  const showDiagram = diagram && diagram.steps.length > 1;
  const showSupplement = comparisons.length > 0 || showDiagram;
  const gapCount = outcome.gaps.length;

  return (
    <article className={styles["outcome"]} aria-labelledby={heading}>
      <div className={styles["overview"]}>
        <div className={styles["answer"]}>
          <h3 id={heading} tabIndex={-1}>
            <InlineCodeText text={outcome.title} />
          </h3>
          <p>
            <InlineCodeText text={outcome.explanation} />
          </p>
          {gapCount > 0 ? (
            <p className={styles["gap"]}>
              {t("brief.outcome.gap", { count: gapCount })}
            </p>
          ) : null}
          {warnings}
          <OutcomeEvidence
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
        {showSupplement ? (
          <div>
            {comparisons.length > 0 ? (
              <OutcomeExample
                key={evidenceKey}
                title={outcome.title}
                examples={comparisons}
              />
            ) : null}
            {showDiagram ? (
              <OutcomeDiagram diagram={diagram} onOpenCode={onOpenCode} />
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
