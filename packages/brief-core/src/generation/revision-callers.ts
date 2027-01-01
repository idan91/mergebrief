import { REVISION_CALLER_FILE } from "../types";
import { splitDiffByFile, type FileDiff } from "../diff/file-diff";
import { parsePatchPaths } from "../diff/chunk-layout/logic/header-paths";
import { parsePatchRows } from "../diff/patch-rows";
import { redactProseSecrets } from "./redaction";

const MAX_CALLERS = 2;
const MAX_CALLER_BYTES = 1024;
const MAX_PATCH_BYTES = 8192;
const MAX_FULL_DIFF = 400_000;
const EXCLUDED =
  /(?:token|secret|credential|password|private|api[_-]?key|fixture|mock|test|spec|vendor|generated)/i;
const MODULE_REMAP =
  /import[-_]?map|["'](?:imports|scopes|alias|paths)["']\s*:|\bresolve\s*:\s*\{|["'][^"'\r\n]*(?:\.js|\/)["']\s*:/i;
const DECLARATION = /^export const ([A-Z][A-Z_0-9]*) = (0|[1-9]\d*);$/;
const DIRECT_IMPORT =
  /^import \{ ([A-Z][A-Z_0-9]*) \} from (["'])\.\/([\w-]+\.js)\2;$/;
const INVALID_MODULE_BINDINGS = new Set(
  "arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield".split(
    " ",
  ),
);
const DIRECT_USE = /^export const ([a-zA-Z_]\w*) = ([A-Z][A-Z_0-9]*);$/;

interface CallerInputs {
  fullDiff: string;
  filteredDiff: string;
  unfilteredDiff: string;
  unpairableFiles: readonly string[];
  sameBase: boolean;
}

interface ChangedExport {
  source: string;
  name: string;
  oldLine: number;
  newLine: number;
}

export interface RevisionCaller extends ChangedExport {
  file: string;
  importLine: number;
  line: number;
  binding: string;
}

function readExport({ file, patch }: FileDiff): ChangedExport | undefined {
  const paths = parsePatchPaths(patch);
  if (
    !REVISION_CALLER_FILE.test(file) ||
    EXCLUDED.test(file) ||
    paths?.pre !== file ||
    paths.post !== file
  ) {
    return undefined;
  }
  const changes = parsePatchRows(patch).filter(
    (row) => !row.oldLine || !row.newLine,
  );
  const [before, after] = changes;
  // A partial prefix cannot rule out a multiline comment or template literal.
  const oldLine = before?.oldLine;
  const newLine = after?.newLine;
  const firstLine = oldLine === 1 && newLine === 1;
  if (changes.length !== 2 || !before || !after || !firstLine) {
    return undefined;
  }
  const old = DECLARATION.exec(before.content);
  const current = DECLARATION.exec(after.content);
  const name = old?.[1];
  if (
    !name ||
    EXCLUDED.test(name) ||
    name !== current?.[1] ||
    !Number.isSafeInteger(Number(old?.[2])) ||
    !Number.isSafeInteger(Number(current[2])) ||
    Number(old?.[2]) === Number(current[2])
  ) {
    return undefined;
  }
  return {
    source: file,
    name,
    oldLine,
    newLine,
  };
}

/** A complete, already supplied module. No resolution of aliases, defaults or arbitrary code. */
function readCaller(
  { file, patch }: FileDiff,
  changed: ChangedExport,
): RevisionCaller | undefined {
  if (
    !REVISION_CALLER_FILE.test(file) ||
    EXCLUDED.test(file) ||
    patch.length > MAX_PATCH_BYTES
  ) {
    return undefined;
  }
  const complete =
    patch.includes("\nnew file mode 100644\n") &&
    patch.includes("\n--- /dev/null\n") &&
    patch.includes("\n@@ -0,0 +1,2 @@\n");
  if (!complete) {
    return undefined;
  }
  const rows = parsePatchRows(patch);
  const [first, second] = rows;
  if (rows.length !== 2 || first?.newLine !== 1 || second?.newLine !== 2) {
    return undefined;
  }
  const imported = DIRECT_IMPORT.exec(first.content);
  const use = DIRECT_USE.exec(second.content);
  if (
    imported?.[1] !== changed.name ||
    use?.[2] !== changed.name ||
    !use[1] ||
    INVALID_MODULE_BINDINGS.has(use[1]) ||
    use[1] === changed.name ||
    EXCLUDED.test(use[1])
  ) {
    return undefined;
  }
  const directory = file.slice(0, file.lastIndexOf("/") + 1);
  if (directory + imported[3] !== changed.source) {
    return undefined;
  }
  return {
    ...changed,
    file,
    importLine: first.newLine,
    line: second.newLine,
    binding: use[1],
  };
}

export function findRevisionCallers(input: CallerInputs): RevisionCaller[] {
  if (
    !input.sameBase ||
    input.unpairableFiles.length > 0 ||
    input.fullDiff.length > MAX_FULL_DIFF ||
    MODULE_REMAP.test(input.fullDiff)
  ) {
    return [];
  }
  const changes = splitDiffByFile(input.filteredDiff);
  const [only] = changes;
  if (
    changes.length !== 1 ||
    !only ||
    input.filteredDiff !== input.unfilteredDiff
  ) {
    return [];
  }
  const changed = readExport(only);
  if (!changed) {
    return [];
  }
  const callers: RevisionCaller[] = [];
  const files = splitDiffByFile(input.fullDiff);
  const directory = changed.source.slice(
    0,
    changed.source.lastIndexOf("/") + 1,
  );
  const moduleName = changed.source.slice(directory.length);
  const prefix = "\n+import { " + changed.name + " } from ";
  const imports = ['"', "'"].map(
    (quote) => prefix + quote + "./" + moduleName + quote + ";\n",
  );
  const counts = new Map<string, number>();
  for (const { file } of files) {
    counts.set(file, (counts.get(file) ?? 0) + 1);
  }
  const candidates = files.filter(({ file, patch }) => {
    const sameDirectory =
      file.slice(0, file.lastIndexOf("/") + 1) === directory;
    const eligible =
      counts.get(file) === 1 &&
      file !== changed.source &&
      sameDirectory &&
      !EXCLUDED.test(file) &&
      patch.length <= MAX_PATCH_BYTES &&
      imports.some((line) => patch.includes(line));
    return eligible;
  });
  for (const file of candidates) {
    const caller = readCaller(file, changed);
    if (
      !caller ||
      [caller.source, caller.name, caller.file, caller.binding].some(
        (text) => redactProseSecrets(text).hits.length > 0,
      )
    ) {
      continue;
    }
    const size = new TextEncoder().encode(
      JSON.stringify([...callers, caller]),
    ).length;
    if (size <= MAX_CALLER_BYTES) {
      callers.push(caller);
      if (callers.length === MAX_CALLERS) {
        break;
      }
    }
  }
  return callers;
}
