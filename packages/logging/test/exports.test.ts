// pino stays behind the boundary: the declarations every `exports` entry
// emits, and everything they reach, import no pino module.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createProgram,
  createSourceFile,
  forEachChild,
  isExportDeclaration,
  isImportDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isStringLiteral,
  parseJsonConfigFileContent,
  readConfigFile,
  ScriptTarget,
  sys,
  type Node,
} from "typescript";
import { describe, expect, it } from "vitest";

const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
const PINO_MODULE = /^pino(-|\/|$)/;
const EXTERNAL_SPECIFIERS_FLOOR = 5;
const EMIT_TIMEOUT_MS = 60_000;

function isExportMap(value: unknown): value is Record<string, string> {
  if (value === null || typeof value !== "object") {
    return false;
  }
  return Object.values(value).every((target) => typeof target === "string");
}

function readEntryFiles(): string[] {
  const manifestPath = join(PACKAGE_DIR, "package.json");
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
  const exportMap =
    manifest !== null && typeof manifest === "object" && "exports" in manifest
      ? manifest.exports
      : undefined;
  if (!isExportMap(exportMap)) {
    throw new Error("package.json exports is not a map of paths");
  }
  return Object.values(exportMap).map((target) => join(PACKAGE_DIR, target));
}

/** Every `.d.ts` the entries emit, by file name, held in memory. */
function emitDeclarations(): Map<string, string> {
  const configPath = join(PACKAGE_DIR, "tsconfig.json");
  const { config } = readConfigFile(configPath, (path) => sys.readFile(path));
  const parsed = parseJsonConfigFileContent(config, sys, dirname(configPath));
  const program = createProgram(readEntryFiles(), {
    ...parsed.options,
    noEmit: false,
    incremental: false,
    declaration: true,
    emitDeclarationOnly: true,
  });
  const declarations = new Map<string, string>();
  program.emit(undefined, (fileName, text) => {
    declarations.set(fileName, text);
  });
  return declarations;
}

function readModuleSpecifier(node: Node): string | undefined {
  const isModuleStatement =
    isImportDeclaration(node) || isExportDeclaration(node);
  if (isModuleStatement && node.moduleSpecifier !== undefined) {
    return isStringLiteral(node.moduleSpecifier)
      ? node.moduleSpecifier.text
      : undefined;
  }
  const isTypeImport =
    isImportTypeNode(node) &&
    isLiteralTypeNode(node.argument) &&
    isStringLiteral(node.argument.literal);
  return isTypeImport ? node.argument.literal.text : undefined;
}

function collectModuleSpecifiers(fileName: string, text: string): string[] {
  const specifiers: string[] = [];

  function visit(node: Node): void {
    const specifier = readModuleSpecifier(node);
    if (specifier !== undefined) {
      specifiers.push(specifier);
    }
    forEachChild(node, visit);
  }
  visit(createSourceFile(fileName, text, ScriptTarget.Latest, true));

  return specifiers;
}

describe("logging public declarations", () => {
  it(
    "import no pino module from any exported entry",
    { timeout: EMIT_TIMEOUT_MS },
    () => {
      const specifiers = [...emitDeclarations()].flatMap(([fileName, text]) =>
        collectModuleSpecifiers(fileName, text),
      );
      const external = specifiers.filter(
        (specifier) => !specifier.startsWith("."),
      );

      expect(external.length).toBeGreaterThanOrEqual(EXTERNAL_SPECIFIERS_FLOOR);
      expect(
        external.filter((specifier) => PINO_MODULE.test(specifier)),
      ).toEqual([]);
    },
  );
});
