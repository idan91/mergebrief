import { useContext, type ReactNode } from "react";
import { TermHighlightContext } from "../../TermText/highlights";
import type { ExplanationOutcome, ExplanationPassage } from "types/explanation";

import { PassageLink } from "../../PassageLink";
import { TermText } from "../../TermText";
import type { TermUses } from "../../TermText/types";
import { DisclosureButton } from "../../DisclosureButton";
import { PassageSnippet } from "./PassageSnippet";
import { useOutcomeEvidenceFacade } from "./useOutcomeEvidenceFacade";
import styles from "./OutcomeEvidence.module.scss";

export interface OutcomeEvidenceProps {
  headingId: string;
  warnings?: ReactNode;
  save?: ReactNode;
  outcome: ExplanationOutcome;
  terms?: TermUses | undefined;
  expanded: boolean;
  onToggle: () => void;
  onOpenCode: (passage: ExplanationPassage) => boolean | void;
  hasDraft?: ((passage: ExplanationPassage) => boolean) | undefined;
}

export function OutcomeEvidence(props: OutcomeEvidenceProps) {
  const { headingId, outcome, terms, expanded, hasDraft, onToggle } = props;
  const hasHighlight = useContext(TermHighlightContext)
    .get(outcome)
    ?.some((range) => range.field === "how");
  const { how } = outcome;
  const {
    t,
    howId,
    howOpen,
    toggleHow,
    snippetId,
    triggerRef,
    mainLabel,
    passage,
    missedNote,
    openPassage,
    dismissSnippet,
  } = useOutcomeEvidenceFacade(props);

  return (
    <div className={styles["evidence"]}>
      <div className={styles["code"]}>
        <span>{t("brief.outcome.inCode")}</span>
        <div className={styles["links"]}>
          <PassageLink
            main
            label={mainLabel}
            passage={outcome.first}
            describedBy={headingId}
            onOpen={openPassage}
            onKeyDown={dismissSnippet}
          />
          {outcome.related.map((related) => (
            <PassageLink
              key={`${related.side}:${related.path}:${related.startId}`}
              label={related.label}
              passage={related}
              describedBy={headingId}
              onOpen={openPassage}
              onKeyDown={dismissSnippet}
            />
          ))}
        </div>
      </div>
      <div className={styles["actions"]}>
        {how ? (
          <DisclosureButton
            panelId={howId}
            headingId={headingId}
            expanded={howOpen}
            onToggle={toggleHow}
          >
            {t("brief.outcome.how")}
            {!howOpen && hasHighlight ? (
              <mark data-revision-highlight="">
                {t("brief.changes.highlightInside")}
              </mark>
            ) : null}
          </DisclosureButton>
        ) : null}
        <DisclosureButton
          ref={triggerRef}
          panelId={snippetId}
          headingId={headingId}
          expanded={expanded}
          onToggle={onToggle}
          onKeyDown={dismissSnippet}
        >
          {t("brief.outcome.snippet")}
        </DisclosureButton>
        <div className={styles["review"]}>
          {props.warnings}
          {props.save}
        </div>
      </div>
      {how ? (
        <p className={styles["how"]} hidden={!howOpen} id={howId}>
          <TermText source={outcome} field="how" uses={terms} />
        </p>
      ) : null}
      <p className={styles["note"]} role="status">
        {missedNote}
      </p>
      <div id={snippetId} hidden={!expanded}>
        {expanded ? (
          <PassageSnippet
            passage={passage}
            drafted={hasDraft?.(passage) === true}
          />
        ) : null}
      </div>
    </div>
  );
}
