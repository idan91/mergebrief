import {
  parseUnifiedDiffPatch,
  resolveFileStatus,
  splitUnifiedDiffByFile,
} from "brief-core/chunk-layout";
import { DiffLineKinds, type DiffLineKind } from "types/diff-lines";

import type { DiffLine } from "@web/utils/diffTokens/types";
import type { ChangedFile, ChangedFilesTotals } from "./types";

function countRows(rows: readonly DiffLine[], kind: DiffLineKind): number {
  return rows.filter((row) => row.kind === kind).length;
}

function shapeChangedFile(path: string, patch: string): ChangedFile {
  const rows: DiffLine[] = parseUnifiedDiffPatch(patch);
  const folderEnd = path.lastIndexOf("/");

  return {
    path,
    folder: folderEnd === -1 ? "" : path.slice(0, folderEnd),
    name: path.slice(folderEnd + 1),
    rows,
    added: countRows(rows, DiffLineKinds.ADD),
    removed: countRows(rows, DiffLineKinds.DEL),
    status: resolveFileStatus(rows),
  };
}

/** Every file a PR's unified diff touches, in diff order, keyed by its post-change path. */
export function deriveChangedFiles(diff: string): ChangedFile[] {
  const patches = splitUnifiedDiffByFile(diff);
  return Array.from(patches, ([path, patch]) => shapeChangedFile(path, patch));
}

export function sumChangedFiles(
  files: readonly ChangedFile[],
): ChangedFilesTotals {
  return {
    files: files.length,
    added: files.reduce((sum, file) => sum + file.added, 0),
    removed: files.reduce((sum, file) => sum + file.removed, 0),
  };
}

/** The most lines one file changes, at least one, so a bar scaled by it never divides by zero. */
export function readLargestChange(files: readonly ChangedFile[]): number {
  const changes = files.map((file) => file.added + file.removed);
  return Math.max(1, ...changes);
}
