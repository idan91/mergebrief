import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedOutcome, CombinedPassage } from "types/combined";
import { DiffSides } from "types/comments";

export function useOutcomeEvidenceFacade(
  outcome: CombinedOutcome,
  expanded: boolean,
) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(0);
  const passages = [outcome.first, ...outcome.related];
  const passage = passages[selected] ?? outcome.first;
  const lines = expanded
    ? passage.lines.map((text, index) => ({
        number: passage.startLine + index,
        text,
      }))
    : [];

  function describePassage(source: CombinedPassage) {
    const { side, kind, path, startLine, endLine } = source;
    const range =
      startLine === endLine ? String(startLine) : `${startLine}–${endLine}`;
    return t("brief.outcome.description", {
      side:
        side === DiffSides.OLD
          ? t("brief.outcome.before")
          : t("brief.outcome.after"),
      kind: t(`brief.outcome.kind.${kind}`),
      path,
      range,
    });
  }

  const showPicker = expanded && outcome.related.length > 0;
  const choices = showPicker ? passages : [];
  const options = choices.map((source, index) => {
    const role =
      index === 0 ? t("brief.outcome.first") : t("brief.outcome.related");
    return t("brief.outcome.choice", {
      role,
      position: index + 1,
      total: passages.length,
      description: describePassage(source),
    });
  });
  const description = describePassage(passage);
  return { passage, description, selected, setSelected, options, lines };
}
