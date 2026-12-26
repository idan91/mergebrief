import { parse } from "postcss-scss";
import ts from "typescript";
import { PassageKinds, type PassageKind } from "types/combined";
import type { CombinedSource, EvidenceContext, SourceAnalysis } from "./types";

const LINE_BREAK = /\r?\n/u;
const DOCUMENT_PATH = /\.(?:mdx?|rst|txt)$/u;
const SCRIPT_PATH = /\.[cm]?[jt]sx?$/u;
const STYLE_PATH = /\.s?css$/u;
/** How a comment line starts in the languages read without a parser. */
const COMMENT_START =
  /^(?:#(?:[\s!]|$)|\/\/|\/\*|\*(?:[\s/]|$)|--(?:\s|$)|<!--)/u;
const TEST_PATH = /\.test\.|\.e2e\.|\/tests?\/|\/e2e\//u;

/** The lines that hold code, or undefined when the file does not parse cleanly. */
function readScriptSyntax(file: CombinedSource): Set<number> | undefined {
  const source = ts.createSourceFile(
    file.path,
    file.text,
    ts.ScriptTarget.Latest,
    true,
  );
  // TypeScript recovers partial trees. Only a clean parse can identify tokens.
  const clean =
    "parseDiagnostics" in source &&
    Array.isArray(source.parseDiagnostics) &&
    source.parseDiagnostics.length === 0;
  if (!clean) {
    return undefined;
  }

  const syntax = new Set<number>();
  const lineAt = (position: number) =>
    source.getLineAndCharacterOfPosition(position).line + 1;
  function visit(node: ts.Node) {
    const skip = ts.isJSDoc(node) || node.kind === ts.SyntaxKind.EndOfFileToken;
    if (skip) {
      return;
    }
    if (ts.isToken(node)) {
      const end = lineAt(node.end - 1);
      for (let line = lineAt(node.getStart(source)); line <= end; line++) {
        syntax.add(line);
      }
      return;
    }
    for (const child of node.getChildren(source)) {
      visit(child);
    }
  }
  visit(source);
  return syntax;
}

function stripScssComments(text: string) {
  const chars = text.split("");
  parse(text).walkComments((comment) => {
    const start = comment.source?.start?.offset;
    const end = comment.source?.end?.offset;
    if (start === undefined || end === undefined) {
      return;
    }
    for (let index = start; index < end; index++) {
      if (chars[index] !== "\n") {
        chars[index] = " ";
      }
    }
  });
  return chars.join("");
}

/** Lines that are neither blank nor, by how they start, a comment. */
function listCodeLines(lines: readonly string[]): Set<number> {
  const syntax = new Set<number>();
  lines.forEach((line, index) => {
    const text = line.trim();
    if (text && !COMMENT_START.test(text)) {
      syntax.add(index + 1);
    }
  });
  return syntax;
}

function readSyntax(
  file: CombinedSource,
  lines: readonly string[],
): Set<number> {
  const { path, text } = file;
  try {
    if (SCRIPT_PATH.test(path)) {
      return readScriptSyntax(file) ?? listCodeLines(lines);
    }
    if (STYLE_PATH.test(path)) {
      return listCodeLines(stripScssComments(text).split(LINE_BREAK));
    }
  } catch {
    // A file the parser refuses is still quoted, and read line by line below.
  }
  return listCodeLines(lines);
}

function analyseSource(file: CombinedSource): SourceAnalysis {
  const lines = file.text.split(LINE_BREAK);
  if (file.text.endsWith("\n")) {
    lines.pop();
  }
  const syntax = DOCUMENT_PATH.test(file.path)
    ? new Set<number>()
    : readSyntax(file, lines);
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
