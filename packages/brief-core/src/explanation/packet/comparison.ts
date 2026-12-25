import {
  DIFF_FILE_HEADER_LEAD,
  HUNK_LEAD,
} from "../../diff/chunk-layout/consts";
import { parsePatchPaths } from "../../diff/chunk-layout/logic/header-paths";
import { splitDiffByFile } from "../../diff/file-diff";
import {
  isAddedRow,
  isRemovedRow,
  parsePatchRows,
} from "../../diff/patch-rows";
import { isKindChange, isQuotable, isWholeFile } from "./headers";
import type {
  ExplanationPacketInput,
  PacketSourceRow,
  ShortenedPatch,
} from "./types";

const COMMIT_SHA = /^(?!0{40})[0-9a-f]{40}$/;

function hasComparison(input: ExplanationPacketInput): boolean {
  const { baseSha, mergeBaseSha, headSha, diff } = input;
  const pinned = [baseSha, mergeBaseSha, headSha].every((ref) =>
    COMMIT_SHA.test(ref),
  );
  const whole = diff.startsWith(DIFF_FILE_HEADER_LEAD) && diff.endsWith("\n");
  const distinct = headSha !== baseSha && headSha !== mergeBaseSha;
  const valid = pinned && distinct && whole && input.complete;
  return valid;
}

interface PacketComparison {
  /** The rows the packet shows, in order. */
  readonly rows: readonly string[];
  readonly sourceMap: ReadonlyMap<number, PacketSourceRow>;
  readonly shortened: readonly ShortenedPatch[];
}

interface RowCounts {
  readonly added: number;
  readonly removed: number;
}

/** Counts that differ from the patch's own mean the brief left rows out, so the file stays whole. */
function findShortened(
  input: ExplanationPacketInput,
  path: string,
  { added, removed }: RowCounts,
): ShortenedPatch | undefined {
  return input.shortened?.find(
    (file) =>
      file.path === path && file.added === added && file.removed === removed,
  );
}

function dropHunks(lines: readonly string[]): readonly string[] {
  const first = lines.findIndex((line) => line.startsWith(HUNK_LEAD));
  return first < 0 ? lines : lines.slice(0, first);
}

/** Every row of the comparison is counted, shown or not. A row no passage could quote stays out of the map. */
export function readComparison(
  input: ExplanationPacketInput,
): PacketComparison | undefined {
  if (!hasComparison(input)) {
    return undefined;
  }
  const patches = splitDiffByFile(input.diff.slice(0, -1));
  const sourceMap = new Map<number, PacketSourceRow>();
  const files = new Set<string>();
  const rows: string[] = [];
  const shortened: ShortenedPatch[] = [];
  let additions = 0;
  let deletions = 0;
  let previous: readonly string[] = [];
  for (const { patch } of patches) {
    const paths = parsePatchPaths(patch);
    if (!paths) {
      return undefined;
    }
    const lines = patch.split("\n");
    const repeated = files.has(paths.post) && !isKindChange(previous, lines);
    if (repeated || !isWholeFile(lines, paths)) {
      return undefined;
    }
    files.add(paths.post);
    previous = lines;

    const patchRows = parsePatchRows(patch);
    const added = patchRows.filter(isAddedRow).length;
    const removed = patchRows.filter(isRemovedRow).length;
    additions += added;
    deletions += removed;
    const short = findShortened(input, paths.post, { added, removed });
    if (short) {
      shortened.push(short);
      rows.push(...dropHunks(lines));
      continue;
    }
    if (isQuotable(lines, paths)) {
      const firstId = rows.length + 1;
      for (const { patchLine, ...source } of patchRows) {
        sourceMap.set(firstId + patchLine, {
          oldPath: paths.pre,
          newPath: paths.post,
          ...source,
        });
      }
    }
    for (const line of lines) {
      rows.push(line);
    }
  }
  const complete =
    files.size === input.expectedFileCount &&
    additions === input.additions &&
    deletions === input.deletions;
  return complete ? { rows, sourceMap, shortened } : undefined;
}
