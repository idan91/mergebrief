import { splitBriefSummary } from "brief-core/sanitized-markdown";
import type { CombinedPassage } from "types/combined";
import { useSnippets } from "./useSnippets";
import type { CombinedResult } from "contract";
import { useMemo, useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonVariants, ButtonSizes } from "@web/components/Button";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { SHORT_SHA_LENGTH } from "../BriefView/consts";
import { CombinedOutcomeView } from "../CombinedOutcome";
import styles from "./CombinedExplanation.module.scss";

export interface DisplayedExplanation {
  result: CombinedResult;
  repeats: boolean;
}

export interface CombinedExplanationProps {
  result: CombinedResult;
  summary?: string;
  onDisplay?: (value: DisplayedExplanation | undefined) => void;
  renderPlan?: (id: string) => ReactNode;
  renderWarnings?: (id: string) => ReactNode;
  onOpen?: (passage: CombinedPassage) => boolean;
  hasDraft?: (passage: CombinedPassage) => boolean;
  onReview?: (() => void) | undefined;
}

export function CombinedExplanation({
  result,
  summary,
  onDisplay,
  renderPlan,
  renderWarnings,
  onOpen,
  hasDraft,
  onReview,
}: CombinedExplanationProps) {
  const { t } = useTranslation();
  const { answer } = result;
  const snippets = useSnippets(answer.outcomes);
  const lede = useMemo(
    () => summary && splitBriefSummary(summary).lede,
    [summary],
  );
  const opening = [answer.headline, answer.summary].filter(Boolean).join(" ");
  const repeats = lede === answer.headline || lede === opening;
  useLayoutEffect(() => {
    onDisplay?.({ result, repeats });
    return () => onDisplay?.(undefined);
  }, [result, repeats, onDisplay]);
  return (
    <section
      className={styles["explanation"]}
      data-repeats-lede={repeats || undefined}
    >
      <div className={styles["toolbar"]}>
        <span>
          {t("combined.explanation.revision", {
            revision: result.headIndex,
            base: result.baseSha.slice(0, SHORT_SHA_LENGTH),
            head: result.headSha.slice(0, SHORT_SHA_LENGTH),
          })}
        </span>
        {onReview ? (
          <Button
            size={ButtonSizes.SM}
            variant={ButtonVariants.GHOST}
            onClick={onReview}
          >
            {t("combined.explanation.review")}
          </Button>
        ) : null}
        <Button
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          role="switch"
          tabIndex={0}
          aria-checked={snippets.all}
          onClick={snippets.toggleAll}
        >
          {t("brief.outcome.showAll")}
          <span aria-hidden="true" className={styles["track"]} />
        </Button>
      </div>
      <h2>
        <InlineCodeText text={answer.headline} />
      </h2>
      {answer.summary ? (
        <p className={styles["summary"]}>
          <InlineCodeText text={answer.summary} />
        </p>
      ) : null}
      <div className={styles["meta"]}>
        <span>
          {t("combined.explanation.count", { count: answer.outcomes.length })}
        </span>
        {answer.omitted ? (
          <span>
            {t("combined.explanation.omitted", { count: answer.omitted })}
          </span>
        ) : null}
        <details>
          <summary>{t("combined.explanation.sources")}</summary>
          <p>
            {t("combined.explanation.generated", {
              model: result.model,
              date: result.generatedAt,
            })}
          </p>
          <ul>
            {result.sources.map((source) => (
              <li
                key={JSON.stringify([
                  source.kind,
                  source.reference,
                  source.version,
                ])}
              >
                {t("combined.explanation.source", {
                  reference: source.reference,
                  version: source.version,
                  date: source.observedAt,
                })}{" "}
                {source.limitation}
              </li>
            ))}
          </ul>
        </details>
      </div>
      {answer.outcomes.map((outcome) => (
        <CombinedOutcomeView
          key={outcome.id}
          headingId={`combined-outcome-${result.id}:${outcome.id}`}
          outcome={outcome}
          expanded={snippets.expanded.has(outcome.id)}
          onToggle={() => snippets.toggle(outcome.id)}
          hasDraft={hasDraft}
          planActions={renderPlan?.(outcome.id)}
          warnings={renderWarnings?.(outcome.id)}
          onOpenCode={(passage) => onOpen?.(passage) ?? false}
        />
      ))}
    </section>
  );
}
