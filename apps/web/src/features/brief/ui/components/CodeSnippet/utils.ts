import { DiffLineKinds } from "types/diff-lines";
import { DiffSides } from "types/comments";
import type { CodeSnippetProps } from ".";

import type { DiffLine } from "@web/utils/diffTokens/types";
const LEADING_SPACE = /^\s*/u;

function readIndent(line: string): string {
  return LEADING_SPACE.exec(line)?.[0] ?? "";
}

/** The lines without the indentation every non-blank one shares. */
export function trimSharedIndent(lines: readonly string[]): string[] {
  const indents = lines
    .filter((line) => line.trim() !== "")
    .map((line) => readIndent(line));
  const [first = "", ...others] = indents;
  let shared = first;
  for (const indent of others) {
    while (!indent.startsWith(shared)) {
      shared = shared.slice(0, -1);
    }
  }

  return lines.map((line) =>
    line.startsWith(shared) ? line.slice(shared.length) : line.trimStart(),
  );
}

/** A passage as diff rows of its one side, numbered as the file numbers them. */
export function buildPassageRows(
  passage: Pick<CodeSnippetProps, "side" | "lines" | "startLine">,
): DiffLine[] {
  const { side, startLine } = passage;
  const lines = trimSharedIndent(passage.lines);

  return lines.map((content, index) => {
    const line = startLine + index;
    return side === DiffSides.OLD
      ? { kind: DiffLineKinds.DEL, content, oldLine: line }
      : { kind: DiffLineKinds.ADD, content, newLine: line };
  });
}

/** `37–38`, or `37` for a single line. */
export function formatRange(startLine: number, endLine: number): string {
  return startLine === endLine ? String(startLine) : `${startLine}–${endLine}`;
}
