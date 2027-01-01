import { useMemo } from "react";
import type { DiffSide } from "types/comments";
import { DiffCodeText } from "@web/components/DiffRows/DiffCodeText";
import { useSnippetTokens } from "@web/hooks/useSnippetTokens";
import { useTokenPlan } from "@web/hooks/useTokenPlan";
import { ChunkTokenStatuses } from "@web/utils/diffTokens/types";
import { readFileName } from "../PassageLink/utils";
import { buildPassageRows, formatRange, getSnippetTokenKey } from "./utils";
import styles from "./CodeSnippet.module.scss";

export interface CodeSnippetProps {
  path: string;
  showFullPath?: boolean;
  preserveIndent?: boolean;
  startLine: number;
  label: string;
  notes: readonly string[];
  side: DiffSide | "related";
  lines: readonly string[];
}

export function CodeSnippet({
  path,
  showFullPath,
  startLine,
  label,
  notes,
  side,
  lines: source,
  preserveIndent = false,
}: CodeSnippetProps) {
  const plan = useTokenPlan();
  const file = showFullPath ? path : readFileName(path);
  const endLine = startLine + source.length - 1;
  const range = formatRange(startLine, endLine);
  const rows = useMemo(
    () => buildPassageRows({ side, startLine, lines: source, preserveIndent }),
    [side, startLine, source, preserveIndent],
  );
  const snippetKey = useMemo(
    () => getSnippetTokenKey(path, rows),
    [path, rows],
  );
  const syntax = useSnippetTokens({
    briefKey: plan.briefKey,
    snippetKey: snippetKey ?? "",
    enabled: snippetKey !== undefined,
    filePath: path,
    rows,
    admitted: plan.admitted,
  });
  const tokensByRow =
    syntax.status === ChunkTokenStatuses.READY ? syntax.tokensByRow : undefined;
  const lines = rows.map((row, index) => ({
    content: row.content,
    number: startLine + index,
    tokens: tokensByRow?.get(index),
  }));
  return (
    <div
      className={styles["snippet"]}
      role="group"
      aria-label={label}
      data-side={side}
    >
      <div className={styles["head"]} title={path}>
        <span>
          {file} · {range}
        </span>
        {notes.map((note) => (
          <span className={styles["note"]} key={note}>
            {note}
          </span>
        ))}
      </div>
      <pre className={styles["code"]}>
        {lines.map(({ content, number, tokens }) => (
          <span className={styles["line"]} key={number}>
            <span aria-hidden="true" className={styles["number"]}>
              {number}
            </span>
            <code>
              <DiffCodeText content={content} tokens={tokens} />
            </code>
          </span>
        ))}
      </pre>
    </div>
  );
}
