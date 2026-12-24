import { splitBriefSummary } from "brief-core/sanitized-markdown";
import type { IntentCheck } from "brief-core/types";
import {
  CombinedVisualKinds,
  type CombinedOutcome,
  type CombinedPassage,
  type CombinedSmallerChange,
  type PicturesVisual,
} from "types/combined";
import { useSnippets } from "./useSnippets";
import type { CombinedResult } from "contract";
import { useMemo, useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { CombinedOutcomeView } from "../CombinedOutcome";
import { locateTerms } from "../TermText/utils";
import { FlowDiagram } from "./FlowDiagram";
import { OpeningFacts } from "./OpeningFacts";
import { ShortenedFiles } from "./ShortenedFiles";
import { SmallerChanges } from "./SmallerChanges";
import { buildHeadingId, showHeading } from "./utils";
import styles from "./CombinedExplanation.module.scss";

export interface CombinedExplanationProps {
  result: CombinedResult;
  summary?: string;
  /** The brief's own check of the stated goals, never the explanation's. */
  intentCheck?: IntentCheck | undefined;
  onShowIntentCheck?: ((focus: boolean) => void) | undefined;
  onDisplay?: (value: CombinedResult | undefined) => void;
  renderSave?: (id: string, headingId: string) => ReactNode;
  renderWarnings?: (id: string) => ReactNode;
  renderPictures?: (visual: PicturesVisual) => ReactNode;
  onOpen?: (
    passage: CombinedPassage,
    change: CombinedOutcome | CombinedSmallerChange,
  ) => boolean;
  hasDraft?: (passage: CombinedPassage) => boolean;
  onReview?: (() => void) | undefined;
}

export function CombinedExplanation({
  result,
  summary,
  intentCheck,
  onShowIntentCheck,
  onDisplay,
  renderSave,
  renderWarnings,
  renderPictures,
  onOpen,
  hasDraft,
  onReview,
}: CombinedExplanationProps) {
  const { t } = useTranslation();
  const { answer } = result;
  const snippets = useSnippets(answer.outcomes);
  const terms = useMemo(() => locateTerms(answer), [answer]);
  const lede = useMemo(
    () => summary && splitBriefSummary(summary).lede,
    [summary],
  );
  const opening = [answer.headline, answer.summary].filter(Boolean).join(" ");
  const repeats = lede === answer.headline || lede === opening;
  useLayoutEffect(() => {
    onDisplay?.(result);
    return () => onDisplay?.(undefined);
  }, [result, onDisplay]);
  const checked = answer.check?.outcomeId;
  const showChecked = checked
    ? () => showHeading(buildHeadingId(result.id, checked))
    : undefined;
  const omitted = answer.omitted
    ? t("combined.explanation.omitted", { count: answer.omitted })
    : undefined;

  return (
    <section
      className={styles["explanation"]}
      data-repeats-lede={repeats || undefined}
    >
      <div className={styles["toolbar"]}>
        <Button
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
      <OpeningFacts
        answer={answer}
        terms={terms}
        intentCheck={intentCheck}
        onShowCheck={showChecked}
        onShowIntentCheck={onShowIntentCheck}
      />
      {answer.flow ? <FlowDiagram flow={answer.flow} /> : null}
      <div className={styles["outcomes"]}>
        {answer.outcomes.map((outcome) => {
          const headingId = buildHeadingId(result.id, outcome.id);
          const { visual } = outcome;
          const pictures =
            visual?.kind === CombinedVisualKinds.PICTURES
              ? renderPictures?.(visual)
              : undefined;
          return (
            <CombinedOutcomeView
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
        {answer.smaller ? (
          <SmallerChanges
            changes={answer.smaller}
            terms={terms}
            onOpenCode={(change) => onOpen?.(change.passage, change) ?? false}
          />
        ) : null}
      </div>
      {omitted || answer.shortened || onReview ? (
        <div className={styles["footer"]}>
          <div className={styles["notes"]}>
            {omitted ? <p>{omitted}</p> : null}
            {answer.shortened ? (
              <ShortenedFiles paths={answer.shortened} />
            ) : null}
          </div>
          {onReview ? (
            <Button
              className={styles["continue"]}
              variant={ButtonVariants.GHOST}
              onClick={onReview}
            >
              {t("combined.explanation.continue")}
              <Icon
                name={IconNames.ARROW_UP}
                rotation={IconRotations.HALF}
                size={IconSizes.MD}
              />
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
