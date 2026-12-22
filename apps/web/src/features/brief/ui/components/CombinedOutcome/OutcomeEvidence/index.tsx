import type { ReactNode } from "react";
import type { CombinedOutcome, CombinedPassage } from "types/combined";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { PassageLink } from "./PassageLink";
import { PassageSnippet } from "./PassageSnippet";
import { useOutcomeEvidenceFacade } from "./useOutcomeEvidenceFacade";
import styles from "./OutcomeEvidence.module.scss";

export interface OutcomeEvidenceProps {
  headingId: string;
  warnings?: ReactNode;
  planActions?: ReactNode;
  outcome: CombinedOutcome;
  expanded: boolean;
  onToggle: () => void;
  onOpenCode: (passage: CombinedPassage) => boolean | void;
  hasDraft?: ((passage: CombinedPassage) => boolean) | undefined;
}

export function OutcomeEvidence(props: OutcomeEvidenceProps) {
  const { headingId, outcome, expanded, hasDraft, onToggle } = props;
  const {
    t,
    snippetId,
    triggerRef,
    passage,
    missedNote,
    openPassage,
    dismissSnippet,
  } = useOutcomeEvidenceFacade(props);
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;
  const toggleLabel = expanded
    ? t("brief.outcome.hide")
    : t("brief.outcome.snippet");
  const mainLabel = t(`brief.outcome.view.${outcome.first.kind}`);
  const links = [
    <PassageLink
      key="main"
      main
      label={mainLabel}
      passage={outcome.first}
      describedBy={headingId}
      onOpen={openPassage}
      onKeyDown={dismissSnippet}
    />,
    ...outcome.related.map((related) => (
      <PassageLink
        key={`${related.side}:${related.path}:${related.startId}`}
        label={related.label}
        passage={related}
        describedBy={headingId}
        onOpen={openPassage}
        onKeyDown={dismissSnippet}
      />
    )),
  ];
  const lastLink = links.pop();

  return (
    <div className={styles["evidence"]}>
      <div className={styles["actions"]}>
        <Button
          ref={triggerRef}
          size={ButtonSizes.SM}
          aria-describedby={headingId}
          aria-expanded={expanded}
          aria-controls={snippetId}
          onClick={onToggle}
          onKeyDown={dismissSnippet}
        >
          <Icon
            name={IconNames.CARET_DOWN}
            rotation={rotation}
            size={IconSizes.SM}
          />
          {toggleLabel}
        </Button>
        {links}
        <span className={styles["tail"]}>
          {lastLink}
          {props.warnings}
          {props.planActions}
        </span>
      </div>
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
