import { useTranslation } from "react-i18next";
import { DiffSides } from "types/comments";
import type { ExplanationPassage } from "types/explanation";

import { CodeSnippet } from "../../../CodeSnippet";

export interface PassageSnippetProps {
  passage: ExplanationPassage;
  /** The reader has a comment draft on exactly these lines. */
  drafted: boolean;
}

/** The passage's own lines, wrapped rather than scrolled. */
export function PassageSnippet(props: PassageSnippetProps) {
  const { t } = useTranslation();
  const { passage, drafted } = props;
  const notes: string[] = [];
  if (passage.side === DiffSides.OLD) {
    notes.push(t("brief.outcome.before"));
  }
  if (drafted) {
    notes.push(t("brief.outcome.draft"));
  }
  return (
    <CodeSnippet
      label={t("brief.outcome.snippetOf", { path: passage.path })}
      path={passage.path}
      side={passage.side}
      startLine={passage.startLine}
      notes={notes}
      lines={passage.lines}
    />
  );
}
