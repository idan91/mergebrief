import { DIFF_FILE_HEADER_LEAD } from "../../diff/chunk-layout/consts";
import { parsePatchPaths } from "../../diff/chunk-layout/logic/header-paths";
import { splitDiffByFile } from "../../diff/file-diff";
import {
  isAddedRow,
  isRemovedRow,
  parsePatchRows,
} from "../../diff/patch-rows";
import { isQuotable, isWholeFile } from "./headers";
import type { CombinedPacketInput, PacketSourceRow } from "./types";

const COMMIT_SHA = /^(?!0{40})[0-9a-f]{40}$/;

function hasComparison(input: CombinedPacketInput): boolean {
  const { baseSha, mergeBaseSha, headSha, diff } = input;
  const pinned = [baseSha, mergeBaseSha, headSha].every((ref) =>
    COMMIT_SHA.test(ref),
  );
  const whole = diff.startsWith(DIFF_FILE_HEADER_LEAD) && diff.endsWith("\n");
  const distinct = headSha !== baseSha && headSha !== mergeBaseSha;
  const valid = pinned && distinct && whole && input.complete;
  return valid;
}

/** Every row of the comparison is counted. A row no passage could quote stays out of the map. */
export function readSourceMap(
  input: CombinedPacketInput,
): ReadonlyMap<number, PacketSourceRow> | undefined {
  if (!hasComparison(input)) {
    return undefined;
  }
  const patches = splitDiffByFile(input.diff.slice(0, -1));
  if (patches.length !== input.expectedFileCount) {
    return undefined;
  }

  const sourceMap = new Map<number, PacketSourceRow>();
  const files = new Set<string>();
  let firstId = 1;
  let additions = 0;
  let deletions = 0;
  for (const { patch } of patches) {
    const paths = parsePatchPaths(patch);
    if (!paths) {
      return undefined;
    }
    if (files.has(paths.post)) {
      return undefined;
    }
    files.add(paths.post);
    const lines = patch.split("\n");
    if (!isWholeFile(lines, paths)) {
      return undefined;
    }

    const quotable = isQuotable(lines, paths);
    for (const row of parsePatchRows(patch)) {
      const { patchLine, ...source } = row;
      if (isAddedRow(row)) {
        additions += 1;
      }
      if (isRemovedRow(row)) {
        deletions += 1;
      }
      if (quotable) {
        sourceMap.set(firstId + patchLine, {
          oldPath: paths.pre,
          newPath: paths.post,
          ...source,
        });
      }
    }
    firstId += lines.length;
  }
  const complete =
    additions === input.additions && deletions === input.deletions;
  return complete ? sourceMap : undefined;
}
