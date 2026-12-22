import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedPassage } from "types/combined";

import type { OutcomeEvidenceProps } from ".";

export function useOutcomeEvidenceFacade({
  outcome,
  expanded,
  onToggle,
  onOpenCode,
}: OutcomeEvidenceProps) {
  const { t } = useTranslation();
  const snippetId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [missed, setMissed] = useState<CombinedPassage>();
  // A closed snippet reopens on the outcome's own passage.
  if (missed && !expanded) {
    setMissed(undefined);
  }

  function openPassage(passage: CombinedPassage) {
    const found = onOpenCode(passage) !== false;
    setMissed(found ? undefined : passage);
    if (!found && !expanded) {
      onToggle();
    }
  }

  function dismissSnippet(event: KeyboardEvent) {
    if (event.key !== "Escape" || !expanded) {
      return;
    }
    event.stopPropagation();
    triggerRef.current?.focus();
    onToggle();
  }

  const missedNote = missed ? t("brief.outcome.missing") : undefined;

  return {
    t,
    snippetId,
    triggerRef,
    passage: missed ?? outcome.first,
    missedNote,
    openPassage,
    dismissSnippet,
  };
}
