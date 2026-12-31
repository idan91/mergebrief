import { splitBriefSummary } from "brief-core/sanitized-markdown";
import type { IntentCheck } from "brief-core/types";
import type {
  ExplanationOutcome,
  ExplanationPassage,
  ExplanationSmallerChange,
  PicturesVisual,
} from "types/explanation";
import type { ExplanationResult } from "contract";
import { useId, useMemo, useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import { TermHighlightContext } from "../TermText/highlights";
import { locateHighlights, type ExplanationHighlights } from "./highlights";
import { TermText } from "../TermText";
import { locateTerms } from "../TermText/utils";
import { AnswerSection } from "./AnswerSection";
import { FlowDiagram } from "./FlowDiagram";
import { OpeningFacts } from "./OpeningFacts";
import { OutcomeList } from "./OutcomeList";
import { SectionHeading } from "../SectionHeading";
import { SectionIndex } from "./SectionIndex";
import { listSections } from "./sections";
import { ShortenedFiles } from "./ShortenedFiles";
import { SmallerChanges } from "./SmallerChanges";
import { SnippetSwitch } from "../SnippetSwitch";
import { UnexplainedGroups } from "./UnexplainedGroups";
import { useSnippets } from "../../hooks/useSnippets";
import { buildHeadingId, buildSectionId, showHeading } from "./utils";
import styles from "./Explanation.module.scss";

export interface ExplanationProps {
  result: ExplanationResult;
  highlights?: ExplanationHighlights | undefined;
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
  highlights,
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
  const phone = useMobileViewport();
  const sections = useMemo(() => listSections(answer), [answer]);
  const marked = useMemo(
    () => locateHighlights(result, sections, highlights),
    [result, sections, highlights],
  );
  const terms = useMemo(
    () => locateTerms(answer, { sections, foldsSmaller: phone }),
    [answer, sections, phone],
  );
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
  const hasNotes = omitted || answer.unexplained || answer.shortened;
  const smaller = sections ? undefined : answer.smaller;
  const slots = {
    renderSave,
    renderWarnings,
    renderPictures,
    hasDraft,
    onOpen,
  };
  const openSmaller = (change: ExplanationSmallerChange) =>
    onOpen?.(change.passage, change) ?? false;
  const snippetSwitch = (
    <SnippetSwitch checked={snippets.all} onToggle={snippets.toggleAll} />
  );

  const content = (
    <section
      className={styles["explanation"]}
      data-repeats-lede={repeats || undefined}
    >
      <h2>
        <TermText source={answer} field="headline" uses={terms} />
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
      {marked.size > 0 ? (
        <p className={styles["highlights"]} role="status">
          {highlights?.span.comparison === "review"
            ? t("brief.changes.highlightReview")
            : t("brief.changes.highlightPrevious")}
        </p>
      ) : null}
      {sections ? (
        <div className={styles["main"]} data-sections>
          <SectionIndex
            sections={sections}
            terms={terms}
            onShow={(number) => showHeading(buildSectionId(result.id, number))}
          >
            {snippetSwitch}
          </SectionIndex>
          {sections.map((section) => (
            <AnswerSection
              key={section.number}
              resultId={result.id}
              section={section}
              terms={terms}
              snippets={snippets}
              slots={slots}
              onOpenSmaller={openSmaller}
            />
          ))}
        </div>
      ) : (
        <section className={styles["main"]} aria-labelledby={mainId}>
          <SectionHeading
            id={mainId}
            title={t("explanation.page.main")}
            count={answer.outcomes.length}
          >
            {snippetSwitch}
          </SectionHeading>
          <OutcomeList
            resultId={result.id}
            outcomes={answer.outcomes}
            terms={terms}
            snippets={snippets}
            slots={slots}
          />
        </section>
      )}
      {smaller ? (
        <SmallerChanges
          changes={smaller}
          terms={terms}
          onOpenCode={openSmaller}
        />
      ) : null}
      {hasNotes ? (
        <div className={styles["notes"]}>
          {omitted ? <p>{omitted}</p> : null}
          {answer.unexplained ? (
            <UnexplainedGroups titles={answer.unexplained} />
          ) : null}
          {answer.shortened ? (
            <ShortenedFiles paths={answer.shortened} />
          ) : null}
        </div>
      ) : null}
    </section>
  );
  return (
    <TermHighlightContext.Provider value={marked}>
      {content}
    </TermHighlightContext.Provider>
  );
}
