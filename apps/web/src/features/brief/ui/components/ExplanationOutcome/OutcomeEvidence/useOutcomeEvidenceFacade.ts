import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ExplanationPassage } from "types/explanation";

import type { OutcomeEvidenceProps } from ".";

export function useOutcomeEvidenceFacade({
  outcome,
  expanded,
  onToggle,
  onOpenCode,
}: OutcomeEvidenceProps) {
  const { t } = useTranslation();
  const howId = useId();
  const [howOpen, setHowOpen] = useState(false);
  const snippetId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [missed, setMissed] = useState<ExplanationPassage>();
  // A closed snippet reopens on the outcome's own passage.
  if (missed && !expanded) {
    setMissed(undefined);
  }

  function openPassage(passage: ExplanationPassage) {
    const found = onOpenCode(passage) !== false;
    setMissed(found ? undefined : passage);
    if (!found && !expanded) {
      onToggle();
    }
  }

  function toggleHow() {
    setHowOpen(!howOpen);
  }

  function dismissSnippet(event: KeyboardEvent) {
    if (event.key !== "Escape" || !expanded) {
      return;
    }
    event.stopPropagation();
    triggerRef.current?.focus();
    onToggle();
  }

  const mainLabel =
    outcome.first.label ?? t(`brief.outcome.view.${outcome.first.kind}`);
  const missedNote = missed ? t("brief.outcome.missing") : undefined;

  return {
    t,
    howId,
    howOpen,
    toggleHow,
    snippetId,
    triggerRef,
    mainLabel,
    passage: missed ?? outcome.first,
    missedNote,
    openPassage,
    dismissSnippet,
  };
}
