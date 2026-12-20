import {
  RequestBounds,
  CallerGaps,
  type CallerGap,
  type RelatedCode,
  type ChangedExport,
  type VerifiedCaller,
} from "contract";
import { formatDisplayPath } from "../../hidden-chars";
import { parsePatchPaths } from "../../diff/chunk-layout/logic/header-paths";
import { splitDiffByFile } from "../../diff/file-diff";
import type { CombinedPacketInput } from "../packet";
import { readSourceMap } from "../packet/comparison";
import { fitsPacketLimits } from "../packet/safety";
import { findCaller, readValues } from "./source";
import type { CallerIndex, ReadCallerBlob } from "./types";
export type { CallerIndex, CallerBlob } from "./types";

const MAX_EXPORT_FILES = 2;
const MAX_CALLERS = 4;
const MAX_PATHS = 512;
export const MAX_CALLER_BYTES = 128 * 1024;

interface ChangedLines {
  readonly removed: Map<number, string>;
  readonly added: Map<number, string>;
}

function supportsPath(path: string) {
  const source =
    path.length <= RequestBounds.PATH_LENGTH &&
    /\.tsx?$/u.test(path) &&
    !path.endsWith(".d.ts");
  if (!source) {
    return false;
  }
  const unsafe = path
    .split("/")
    .some(
      (part) =>
        !part || part === "." || part === ".." || part.toLowerCase() === ".git",
    );
  const supported =
    !unsafe && !path.includes("\\") && formatDisplayPath(path) === path;
  return supported;
}

function readComparison(input: CombinedPacketInput) {
  if (!fitsPacketLimits(input)) {
    return undefined;
  }
  const rows = readSourceMap(input);
  if (!rows) {
    return undefined;
  }
  // A pure move has no source rows. Exclude both names from the search.
  const changed = new Set<string>();
  for (const { patch } of splitDiffByFile(input.diff)) {
    const paths = parsePatchPaths(patch);
    if (!paths) {
      return undefined;
    }
    changed.add(paths.pre);
    changed.add(paths.post);
  }
  const files = new Map<string, ChangedLines>();
  for (const { oldLine, newLine, oldPath, newPath, content } of rows.values()) {
    const eligible =
      oldPath === newPath && /\d/u.test(content) && supportsPath(newPath);
    if (!eligible) {
      continue;
    }
    const file = files.get(newPath) ?? {
      added: new Map<number, string>(),
      removed: new Map<number, string>(),
    };
    if (oldLine === undefined && newLine) {
      file.added.set(newLine, content);
    }
    if (newLine === undefined && oldLine) {
      file.removed.set(oldLine, content);
    }
    files.set(newPath, file);
  }
  return { changed, files };
}

async function readPair(
  input: CombinedPacketInput,
  read: ReadCallerBlob,
  path: string,
) {
  const before = await read(input.mergeBaseSha, path);
  const after = before && (await read(input.headSha, path));
  if (!before || !after) {
    return { ok: false, error: CallerGaps.UNAVAILABLE } as const;
  }
  const oversized =
    Buffer.byteLength(before.text) > MAX_CALLER_BYTES ||
    Buffer.byteLength(after.text) > MAX_CALLER_BYTES;
  if (oversized) {
    return { ok: false, error: CallerGaps.TRUNCATED } as const;
  }
  const sameBlob = before.blobSha === after.blobSha;
  const sameText = before.text === after.text;
  const pinned =
    sameBlob === sameText &&
    before.blobSha.length > 0 &&
    after.blobSha.length > 0 &&
    before.path === path &&
    after.path === path &&
    before.ref === input.mergeBaseSha &&
    after.ref === input.headSha;
  if (!pinned) {
    return { ok: false, error: CallerGaps.UNVERIFIED } as const;
  }
  return { ok: true, value: { before, after } } as const;
}

function selectExportFiles(files: Map<string, ChangedLines>) {
  const rows = Array.from(files);
  const eligible = rows.filter(
    ([, lines]) => lines.added.size && lines.removed.size,
  );
  const ranked = Map.groupBy(eligible, ([, lines]) => {
    const added = Array.from(lines.added.values());
    return added.some((line) => /\bexport\s+const\b/u.test(line));
  });
  return [...(ranked.get(true) ?? []), ...(ranked.get(false) ?? [])];
}

async function readChanges(
  input: CombinedPacketInput,
  files: Map<string, ChangedLines>,
  read: ReadCallerBlob,
  gaps: Set<CallerGap>,
) {
  const changes: ChangedExport[] = [];
  const eligible = selectExportFiles(files);
  if (eligible.length > MAX_EXPORT_FILES) {
    gaps.add(CallerGaps.TRUNCATED);
  }
  const selected = eligible.slice(0, MAX_EXPORT_FILES);
  const pending = selected.map(async ([path, lines]) => ({
    pair: await readPair(input, read, path),
    lines,
  }));
  for (const { pair, lines } of await Promise.all(pending)) {
    if (!pair.ok) {
      gaps.add(pair.error);
      continue;
    }
    const oldValues = readValues(pair.value.before, lines.removed);
    const newValues = readValues(pair.value.after, lines.added);
    if (!oldValues || !newValues) {
      gaps.add(CallerGaps.UNSUPPORTED);
      continue;
    }
    for (const [symbol, after] of newValues) {
      const before = oldValues.get(symbol);
      if (!before || before.value === after.value) {
        continue;
      }
      changes.push({ symbol, before, after });
    }
  }
  return changes;
}

export async function verifyCallers(
  input: CombinedPacketInput,
  index: CallerIndex,
  read: ReadCallerBlob,
): Promise<RelatedCode> {
  if (index.ref !== input.headSha) {
    return { callers: [], gaps: [CallerGaps.UNVERIFIED] };
  }
  const patch = readComparison(input);
  if (!patch) {
    return { callers: [], gaps: [CallerGaps.UNVERIFIED] };
  }
  const gaps = new Set<CallerGap>();
  const callers: VerifiedCaller[] = [];
  const selected = index.paths.slice(0, MAX_PATHS);
  const paths = new Set(selected.filter(supportsPath));
  const supported = paths.size > 0;

  for (const path of patch.changed) {
    paths.delete(path);
  }
  const truncated =
    index.truncated ||
    index.paths.length > MAX_PATHS ||
    paths.size > MAX_CALLERS;
  if (truncated) {
    gaps.add(CallerGaps.TRUNCATED);
  }
  if (!paths.size) {
    const gap = supported ? CallerGaps.UNVERIFIED : CallerGaps.UNSUPPORTED;
    return { callers, gaps: truncated ? [...gaps] : [gap] };
  }
  const changes = await readChanges(input, patch.files, read, gaps);
  if (!changes.length) {
    if (!gaps.size) {
      gaps.add(CallerGaps.UNSUPPORTED);
    }
    return { callers, gaps: [...gaps] };
  }

  const candidates = Array.from(paths).slice(0, MAX_CALLERS);
  const pending = candidates.map((path) => readPair(input, read, path));
  for (const source of await Promise.all(pending)) {
    if (!source.ok) {
      gaps.add(source.error);
      continue;
    }
    const { before, after } = source.value;
    if (before.blobSha !== after.blobSha) {
      gaps.add(CallerGaps.UNVERIFIED);
      continue;
    }
    const caller = findCaller(after, changes);
    if (typeof caller === "string") {
      gaps.add(caller);
    } else {
      callers.push(caller);
    }
  }
  return { callers, gaps: [...gaps] };
}
