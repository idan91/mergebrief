import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { DiffSides } from "types/comments";

import { useSnippetTokens } from "@web/hooks/useSnippetTokens";
import { useTokenPlan } from "@web/hooks/useTokenPlan";
import { ChunkTokenStatuses } from "@web/utils/diffTokens/types";
import { buildSnippetKey } from "@web/utils/diffTokens/utils";
import { readFileName } from "../../../PassageLink/utils";
import { buildPassageRows, formatRange } from "./utils";
import type { PassageSnippetProps } from ".";

export function usePassageSnippetFacade({
  passage,
  drafted,
}: PassageSnippetProps) {
  const { t } = useTranslation();
  const plan = useTokenPlan();
  const { path, side, startLine, endLine } = passage;
  const rows = useMemo(() => buildPassageRows(passage), [passage]);
  const snippetKey = useMemo(() => buildSnippetKey(path, rows), [path, rows]);
  const tokens = useSnippetTokens({
    briefKey: plan.briefKey,
    snippetKey,
    filePath: path,
    rows,
    admitted: plan.admitted,
  });
  const tokensByRow =
    tokens.status === ChunkTokenStatuses.READY ? tokens.tokensByRow : undefined;
  const lines = rows.map((row, index) => ({
    content: row.content,
    number: startLine + index,
    tokens: tokensByRow?.get(index),
  }));
  const notes: string[] = [];
  if (side === DiffSides.OLD) {
    notes.push(t("brief.outcome.before"));
  }
  if (drafted) {
    notes.push(t("brief.outcome.draft"));
  }

  return {
    lines,
    file: readFileName(path),
    range: formatRange(startLine, endLine),
    label: t("brief.outcome.snippetOf", { path }),
    notes,
  };
}
