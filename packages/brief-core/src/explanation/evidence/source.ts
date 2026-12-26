import { PassageKinds, type PassageKind } from "types/explanation";
import type {
  ExplanationSource,
  EvidenceContext,
  SourceAnalysis,
} from "./types";

const LINE_BREAK = /\r?\n/u;
const DOCUMENT_PATH = /\.(?:mdx?|rst|txt)$/u;
const LINE_COMMENT = /^(?:#(?:[\s!]|$)|\/\/|\*(?:[\s/]|$)|--(?:\s|$)|<!--)/u;
/** Elsewhere a line that opens with a slash and a star is a path pattern. */
const BLOCK_COMMENT_PATH =
  /\.(?:[cm]?[jt]sx?|json[c5]?|vue|svelte|astro|html?|css|s[ac]ss|less|[ch]|cc|cpp|cxx|hpp|hh|cs|mm?|java|kts?|scala|groovy|gradle|swift|dart|go|rs|php|sql|proto|prisma|tf|hcl|sol)$/iu;
const BLOCK_START = "/*";
const BLOCK_END = "*/";
const TEST_PATH = /\.(?:test|spec|e2e)\.|(?:^|\/)(?:tests?|e2e)\//u;

/**
 * Lines that hold something other than a comment, read line by line. A full
 * parse is out: the file is the author's, and nested source can hang a parser.
 */
function listCodeLines(path: string, lines: readonly string[]): Set<number> {
  const hasBlocks = BLOCK_COMMENT_PATH.test(path);
  const syntax = new Set<number>();
  let inBlock = false;
  lines.forEach((line, index) => {
    let text = line.trim();
    const opens = hasBlocks && text.startsWith(BLOCK_START);
    if (inBlock || opens) {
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

function analyseSource(file: ExplanationSource): SourceAnalysis {
  const lines = file.text.split(LINE_BREAK);
  if (file.text.endsWith("\n")) {
    lines.pop();
  }
  const syntax = DOCUMENT_PATH.test(file.path)
    ? new Set<number>()
    : listCodeLines(file.path, lines);
  return { lines, syntax };
}

export function readSource(
  { analyses }: EvidenceContext,
  file: ExplanationSource,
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
