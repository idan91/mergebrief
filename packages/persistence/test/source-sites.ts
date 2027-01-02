// The package's sources as syntax trees, for the tests that read a rule from them.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createSourceFile,
  forEachChild,
  isFunctionDeclaration,
  isMethodDeclaration,
  ScriptTarget,
  type Node,
  type SourceFile,
} from "typescript";

export const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url));

export interface SourceSite {
  readonly file: string;
  readonly enclosing: string;
  readonly node: Node;
}

export function listSourceFiles(): string[] {
  return readdirSync(SRC_DIR, { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(".ts"));
}

const sourceByFile = new Map<string, SourceFile>();

export function parseSource(file: string): SourceFile {
  const cached = sourceByFile.get(file);
  if (cached !== undefined) {
    return cached;
  }
  const text = readFileSync(join(SRC_DIR, file), "utf8");
  const parsed = createSourceFile(file, text, ScriptTarget.Latest, true);
  sourceByFile.set(file, parsed);
  return parsed;
}

export function readFunctionName(node: Node): string | undefined {
  if (isFunctionDeclaration(node) || isMethodDeclaration(node)) {
    return node.name?.getText();
  }
  return undefined;
}

/** Every node `matches` accepts in `files`, with the named function it sits in. */
export function collectSites(
  matches: (node: Node) => boolean,
  files: readonly string[],
): SourceSite[] {
  const sites: SourceSite[] = [];

  function visit(file: string, node: Node, enclosing: string): void {
    if (matches(node)) {
      sites.push({ file, enclosing, node });
    }
    const name = readFunctionName(node) ?? enclosing;
    forEachChild(node, (child) => {
      visit(file, child, name);
    });
  }
  for (const file of files) {
    visit(file, parseSource(file), "module");
  }

  return sites;
}

export function formatSite(site: SourceSite): string {
  return `${site.file} ${site.enclosing}`;
}
