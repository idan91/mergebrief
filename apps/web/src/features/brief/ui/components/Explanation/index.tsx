import { splitBriefSummary } from "brief-core/sanitized-markdown";
import type { IntentCheck } from "brief-core/types";
import {
  ExplanationVisualKinds,
  type ExplanationOutcome,
  type ExplanationPassage,
  type ExplanationSmallerChange,
  type PicturesVisual,
} from "types/explanation";
import { useSnippets } from "./useSnippets";
import type { ExplanationResult } from "contract";
import { useId, useMemo, useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { ExplanationOutcomeView } from "../ExplanationOutcome";
import { locateTerms } from "../TermText/utils";
import { FlowDiagram } from "./FlowDiagram";
import { OpeningFacts } from "./OpeningFacts";
import { SectionHeading } from "./SectionHeading";
import { ShortenedFiles } from "./ShortenedFiles";
import { SmallerChanges } from "./SmallerChanges";
import { SnippetSwitch } from "./SnippetSwitch";
import { buildHeadingId, showHeading } from "./utils";
import styles from "./Explanation.module.scss";

export interface ExplanationProps {
  result: ExplanationResult;
  summary?: string;
  /** The brief's own check of the stated goals, never the explanation's. */
  intentCheck?: IntentCheck | undefined;
  onShowIntentCheck?: ((focus: boolean) => void) | undefined;
  onDisplay?: (value: ExplanationResult | undefined) => void;
  renderSave?: (id: string, headingId: string) => ReactNode;
  renderWarnings?: (id: string) => ReactNode;
  renderPictures?: (visual: PicturesVisual) => ReactNode;
  onOpen?: (
    passage: ExplanationPassage,
    change: ExplanationOutcome | ExplanationSmallerChange,
  ) => boolean;
  hasDraft?: (passage: ExplanationPassage) => boolean;
}

export function Explanation({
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
}: ExplanationProps) {
  const { t } = useTranslation();
  const mainId = useId();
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
    ? t("explanation.page.omitted", { count: answer.omitted })
    : undefined;

  return (
    <section
      className={styles["explanation"]}
      data-repeats-lede={repeats || undefined}
    >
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
      <section className={styles["main"]} aria-labelledby={mainId}>
        <SectionHeading
          id={mainId}
          title={t("explanation.page.main")}
          count={answer.outcomes.length}
        >
          <SnippetSwitch checked={snippets.all} onToggle={snippets.toggleAll} />
        </SectionHeading>
        <div className={styles["outcomes"]}>
          {answer.outcomes.map((outcome) => {
            const headingId = buildHeadingId(result.id, outcome.id);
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
      </section>
      {answer.smaller ? (
        <SmallerChanges
          changes={answer.smaller}
          terms={terms}
          onOpenCode={(change) => onOpen?.(change.passage, change) ?? false}
        />
      ) : null}
      {omitted || answer.shortened ? (
        <div className={styles["notes"]}>
          {omitted ? <p>{omitted}</p> : null}
          {answer.shortened ? (
            <ShortenedFiles paths={answer.shortened} />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
