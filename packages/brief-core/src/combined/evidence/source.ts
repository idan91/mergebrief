import { PassageKinds, type PassageKind } from "types/combined";
import type { CombinedSource, EvidenceContext, SourceAnalysis } from "./types";

const LINE_BREAK = /\r?\n/u;
const DOCUMENT_PATH = /\.(?:mdx?|rst|txt)$/u;
const LINE_COMMENT = /^(?:#(?:[\s!]|$)|\/\/|\*(?:[\s/]|$)|--(?:\s|$)|<!--)/u;
const BLOCK_START = "/*";
const BLOCK_END = "*/";
const TEST_PATH = /\.test\.|\.e2e\.|\/tests?\/|\/e2e\//u;

/**
 * Lines that hold something other than a comment, read line by line. A full
 * parse is out: the file is the author's, and nested source can hang a parser.
 */
function listCodeLines(lines: readonly string[]): Set<number> {
  const syntax = new Set<number>();
  let inBlock = false;
  lines.forEach((line, index) => {
    let text = line.trim();
    if (inBlock || text.startsWith(BLOCK_START)) {
      const from = inBlock ? 0 : BLOCK_START.length;
      const end = text.indexOf(BLOCK_END, from);
      inBlock = end === -1;
      text = inBlock ? "" : text.slice(end + BLOCK_END.length).trim();
    }
    if (text && !LINE_COMMENT.test(text)) {
      syntax.add(index + 1);
    }
  });
  return syntax;
}

function analyseSource(file: CombinedSource): SourceAnalysis {
  const lines = file.text.split(LINE_BREAK);
  if (file.text.endsWith("\n")) {
    lines.pop();
  }
  const syntax = DOCUMENT_PATH.test(file.path)
    ? new Set<number>()
    : listCodeLines(lines);
  return { lines, syntax };
}

export function readSource(
  { analyses }: EvidenceContext,
  file: CombinedSource,
): SourceAnalysis {
  const analysis = analyses.get(file) ?? analyseSource(file);
  analyses.set(file, analysis);
  return analysis;
}

export function classifyPassage(
  path: string,
  source: SourceAnalysis,
  start: number,
  end: number,
): PassageKind {
  if (DOCUMENT_PATH.test(path)) {
    return PassageKinds.DOCUMENTATION;
  }
  for (let line = start; line <= end; line++) {
    if (source.syntax.has(line)) {
      return TEST_PATH.test(path) ? PassageKinds.TEST : PassageKinds.CODE;
    }
  }
  return PassageKinds.COMMENT;
}
