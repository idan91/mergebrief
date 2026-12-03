import { readLargestChange, sumChangedFiles } from "../changed-files";
import { readSharedRoot } from "../changed-files/tree";
import type { ChangedFile } from "../changed-files/types";
import { OPEN_BY_DEFAULT_ROW_BUDGET } from "./consts";
import type { ChangedFilesSummary, OpenByPath } from "./types";

function countDiffRows(files: readonly ChangedFile[]): number {
  return files.reduce((sum, file) => sum + file.rows.length, 0);
}

export function summarizeChangedFiles(
  files: readonly ChangedFile[],
): ChangedFilesSummary {
  return {
    totals: sumChangedFiles(files),
    root: readSharedRoot(files),
    largestChange: readLargestChange(files),
    chunkSizes: files.map((file) => ({
      file: file.path,
      rowCount: file.rows.length,
    })),
    opensByDefault: countDiffRows(files) <= OPEN_BY_DEFAULT_ROW_BUDGET,
  };
}

export function readOpen(
  openByPath: OpenByPath,
  path: string,
  fallback: boolean,
): boolean {
  return Object.hasOwn(openByPath, path) ? openByPath[path] === true : fallback;
}

export function setEveryOpen(
  files: readonly ChangedFile[],
  open: boolean,
): OpenByPath {
  return Object.fromEntries(files.map((file) => [file.path, open]));
}

/** A file's folder below the shared one, with a trailing slash; empty when it sits directly in it. */
export function formatFolderLabel(folder: string, root: string): string {
  const below = folder.slice(root.length).replace(/^\//, "");
  return below === "" ? "" : `${below}/`;
}
