import { parse } from "postcss-scss";
import ts from "typescript";
import { PassageKinds, type PassageKind } from "types/combined";
import type {
  CombinedSource,
  EvidenceContext,
  SourceAnalysis,
  StatementRange,
} from "./types";

const TEST_PATH = /\.test\.|\.e2e\.|\/tests?\/|\/e2e\//u;

function readTypeScript(file: CombinedSource) {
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
  const statements: StatementRange[][] = [];
  const lineAt = (position: number) =>
    source.getLineAndCharacterOfPosition(position).line + 1;
  function visit(node: ts.Node) {
    const skip = ts.isJSDoc(node) || node.kind === ts.SyntaxKind.EndOfFileToken;
    if (skip) {
      return;
    }
    const list = ts.isBlock(node) || ts.isSourceFile(node);
    if (list) {
      const siblings = node.statements.map((statement) => ({
        start: lineAt(statement.getStart(source)),
        end: lineAt(statement.end - 1),
      }));
      statements.push(siblings);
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
  return { syntax, statements };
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

function analyseSource(file: CombinedSource): SourceAnalysis | undefined {
  const { path, text } = file;
  const lines = text.split("\n");
  if (text.endsWith("\n")) {
    lines.pop();
  }
  if (path.endsWith(".md")) {
    return { lines, syntax: new Set() };
  }
  try {
    if (/\.tsx?$/u.test(path)) {
      const analysis = readTypeScript(file);
      return analysis ? { lines, ...analysis } : undefined;
    }
    let code: string;
    if (path.endsWith(".json")) {
      JSON.parse(text);
      code = text;
    } else if (path.endsWith(".scss")) {
      code = stripScssComments(text);
    } else {
      return undefined;
    }
    const syntax = new Set<number>();
    code.split("\n").forEach((line, index) => {
      if (line.trim()) {
        syntax.add(index + 1);
      }
    });
    return { lines, syntax };
  } catch {
    return undefined;
  }
}

export function readSource(
  context: EvidenceContext,
  file: CombinedSource,
): SourceAnalysis | undefined {
  if (!context.analyses.has(file)) {
    context.analyses.set(file, analyseSource(file));
  }
  return context.analyses.get(file);
}

export function classifyPassage(
  path: string,
  source: SourceAnalysis,
  start: number,
  end: number,
): PassageKind {
  if (path.endsWith(".md")) {
    return PassageKinds.DOCUMENTATION;
  }
  for (let line = start; line <= end; line++) {
    if (source.syntax.has(line)) {
      return TEST_PATH.test(path) ? PassageKinds.TEST : PassageKinds.CODE;
    }
  }
  return PassageKinds.COMMENT;
}
