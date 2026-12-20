import { splitBriefSummary } from "brief-core/sanitized-markdown";
import type { CombinedResult } from "contract";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { SHORT_SHA_LENGTH } from "../BriefView/consts";
import { CombinedOutcomeView } from "../CombinedOutcome";
import styles from "./CombinedExplanation.module.scss";

export interface CombinedExplanationProps {
  result: CombinedResult;
  summary?: string;
  onReview?: (() => void) | undefined;
}

export function CombinedExplanation({
  result,
  summary,
  onReview,
}: CombinedExplanationProps) {
  const { t } = useTranslation();
  const { answer } = result;
  const lede = useMemo(
    () => summary && splitBriefSummary(summary).lede,
    [summary],
  );
  return (
    <section
      className={styles["explanation"]}
      data-repeats-lede={lede === answer.lead || undefined}
    >
      <h2>
        <InlineCodeText text={answer.lead} />
      </h2>
      <div className={styles["toolbar"]}>
        <span>
          {t("combined.explanation.count", { count: answer.outcomes.length })}
        </span>
        <span>
          {t("combined.explanation.revision", {
            revision: result.headIndex,
            base: result.baseSha.slice(0, SHORT_SHA_LENGTH),
            head: result.headSha.slice(0, SHORT_SHA_LENGTH),
          })}
        </span>
        {onReview ? (
          <Button onClick={onReview}>{t("combined.explanation.review")}</Button>
        ) : null}
      </div>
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
      {answer.outcomes.map((outcome) => (
        <CombinedOutcomeView key={outcome.id} outcome={outcome} />
      ))}
    </section>
  );
}
