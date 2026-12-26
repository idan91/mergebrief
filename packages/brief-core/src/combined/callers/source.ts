import { posix } from "node:path";
import ts from "typescript";
import {
  CallerGaps,
  type CallerGap,
  type ChangedExport,
  type VerifiedCaller,
} from "contract";
import type { CallerBlob } from "./types";

function analyseSource<Value>(
  blob: CallerBlob,
  analyse: (file: ts.SourceFile) => Value,
) {
  // A file-range read uses LF boundaries. The compiler counts additional line terminators.
  const invalid =
    blob.text.includes("\u0000") || /\r(?!\n)|[\p{Zl}\p{Zp}]/u.test(blob.text);
  if (invalid) {
    return undefined;
  }
  try {
    const file = ts.createSourceFile(
      blob.path,
      blob.text,
      ts.ScriptTarget.Latest,
      true,
    );
    const clean =
      "parseDiagnostics" in file &&
      Array.isArray(file.parseDiagnostics) &&
      file.parseDiagnostics.length === 0;
    return clean ? analyse(file) : undefined;
  } catch {
    // Deeply nested untrusted syntax can exhaust the parser or binder stack.
    return undefined;
  }
}

function readLine(file: ts.SourceFile, node: ts.Node) {
  const start = node.getStart(file);
  return file.getLineAndCharacterOfPosition(start).line + 1;
}

export function readValues(
  blob: CallerBlob,
  rows: ReadonlyMap<number, string>,
): Map<string, ChangedExport["after"]> | undefined {
  return analyseSource(blob, (file) => {
    createChecker(file);
    if (!hasValidBindings(file)) {
      return undefined;
    }
    const { path, ref } = blob;
    const lines = blob.text.split("\n");
    const values = new Map<string, ChangedExport["after"]>();
    for (const statement of file.statements) {
      if (!ts.isVariableStatement(statement)) {
        continue;
      }
      const exported = statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      );
      const constant = statement.declarationList.flags & ts.NodeFlags.Const;
      if (!exported || !constant) {
        continue;
      }

      for (const { name, initializer } of statement.declarationList
        .declarations) {
        if (!initializer || !ts.isIdentifier(name)) {
          continue;
        }
        if (!ts.isNumericLiteral(initializer)) {
          continue;
        }
        const from = readLine(file, initializer);
        const value = Number(initializer.text);
        const changed =
          rows.has(from) &&
          rows.get(from) === lines[from - 1] &&
          Number.isSafeInteger(value);
        if (changed) {
          values.set(name.text, { path, ref, from, to: from, value });
        }
      }
    }
    return values;
  });
}

function hasValidBindings(file: ts.SourceFile) {
  const bound =
    "bindDiagnostics" in file &&
    Array.isArray(file.bindDiagnostics) &&
    file.bindDiagnostics.length === 0;
  return bound;
}

function createChecker(file: ts.SourceFile) {
  // The compiler can bind this file only. It never sees the host filesystem or a project config.
  const host: ts.CompilerHost = {
    fileExists: (path) => path === file.fileName,
    readFile: (path) => (path === file.fileName ? file.text : undefined),
    getSourceFile: (path) => (path === file.fileName ? file : undefined),
    getDefaultLibFileName: () => "",
    writeFile: () => {},
    getCurrentDirectory: () => "",
    getDirectories: () => [],
    getCanonicalFileName: (path) => path,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  const program = ts.createProgram(
    [file.fileName],
    { noLib: true, noResolve: true, types: [], noEmit: true },
    host,
  );
  return program.getTypeChecker();
}

function resolveImport(path: string, specifier: string) {
  const relative = specifier.startsWith("./") || specifier.startsWith("../");
  if (!relative || /[?#%\\]/u.test(specifier)) {
    return undefined;
  }
  const target = posix.join(posix.dirname(path), specifier);
  if (/\.tsx?$/u.test(target)) {
    return target;
  }
  return target.replace(/\.js$/u, "") + ".ts";
}

function isValueUse(node: ts.Identifier) {
  const parent = node.parent;
  if (ts.isCallExpression(parent)) {
    return parent.expression !== node;
  }
  if (ts.isJsxExpression(parent)) {
    return parent.expression === node;
  }
  const assigned =
    ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent);
  const used = assigned && parent.initializer === node;
  return used;
}

export function findCaller(
  blob: CallerBlob,
  changes: readonly ChangedExport[],
): VerifiedCaller | CallerGap {
  const result = analyseSource(blob, (file) => findUse(file, blob, changes));
  return result ?? CallerGaps.UNSUPPORTED;
}

function findUse(
  file: ts.SourceFile,
  blob: CallerBlob,
  changes: readonly ChangedExport[],
) {
  const checker = createChecker(file);
  if (!hasValidBindings(file)) {
    return CallerGaps.AMBIGUOUS;
  }
  let gap: CallerGap | undefined;
  const imports = new Map<ts.Symbol, ChangedExport>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) {
      continue;
    }
    const { moduleSpecifier, importClause } = statement;
    const bindings = importClause?.namedBindings;
    const named =
      bindings &&
      ts.isNamedImports(bindings) &&
      !importClause.isTypeOnly &&
      ts.isStringLiteral(moduleSpecifier);
    if (!named) {
      continue;
    }
    const target = resolveImport(blob.path, moduleSpecifier.text);
    for (const specifier of bindings.elements) {
      if (specifier.isTypeOnly) {
        continue;
      }
      const imported = specifier.propertyName ?? specifier.name;
      const unresolved =
        !target && changes.some((item) => item.symbol === imported.text);
      if (unresolved) {
        gap = CallerGaps.UNSUPPORTED;
      }
      const change = changes.find(
        (item) => item.after.path === target && item.symbol === imported.text,
      );
      if (!change) {
        continue;
      }
      const binding = checker.getSymbolAtLocation(specifier.name);
      if (binding?.declarations?.length !== 1) {
        return CallerGaps.AMBIGUOUS;
      }
      imports.set(binding, change);
    }
  }

  const visit = (node: ts.Node): VerifiedCaller | undefined => {
    const value = ts.isIdentifier(node) && isValueUse(node);
    if (value) {
      const symbol = checker.getSymbolAtLocation(node);
      const change = symbol && imports.get(symbol);
      if (change) {
        const from = readLine(file, node);
        return {
          ...change,
          use: { ref: blob.ref, path: blob.path, from, to: from },
        };
      }
    }
    return ts.forEachChild(node, visit);
  };
  return ts.forEachChild(file, visit) ?? gap ?? CallerGaps.UNVERIFIED;
}
