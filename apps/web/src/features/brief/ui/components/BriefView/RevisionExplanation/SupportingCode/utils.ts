import {
  parseUnifiedDiffPatch,
  splitUnifiedDiffByFile,
  parsePatchPaths,
} from "brief-core/chunk-layout";
import { DiffLineKinds } from "types";
import type { RevisionEffect } from "brief-core/types";
import type { FileRowsCache } from "../../../../../model/file-rows/cache";
import type { RevisionPresentation } from "../../../../../model/comparison/revision-explanation";

export interface EvidenceLine {
  file: string;
  line: number;
  side: "old" | "new" | "related";
  content: string;
}

export function readEvidence(
  view: RevisionPresentation,
  effect: RevisionEffect,
  diff: string,
  full: FileRowsCache | undefined,
): EvidenceLine[] {
  const patches = splitUnifiedDiffByFile(diff);
  const chunks = view.narrative?.chunks ?? view.delta?.chunks ?? [];
  const result: EvidenceLine[] = [];
  for (const ref of effect.support) {
    const matches = chunks.filter((chunk) => chunk.id === ref.chunkId);
    const [chunk] = matches;
    if (!chunk || matches.length !== 1) {
      continue;
    }
    const removed = ref.side === "old";
    const ranges = removed ? chunk.removedRanges : chunk.addedRanges;
    if (
      !ranges.some((range) => range.start <= ref.line && range.end >= ref.line)
    ) {
      continue;
    }
    const patch = patches.get(chunk.file);
    if (!patch) {
      continue;
    }
    const rows = parseUnifiedDiffPatch(patch).filter((row) =>
      removed
        ? row.kind === DiffLineKinds.DEL && row.oldLine === ref.line
        : row.kind === DiffLineKinds.ADD && row.newLine === ref.line,
    );
    const [row] = rows;
    if (row && rows.length === 1) {
      const file = removed
        ? (parsePatchPaths(patch)?.pre ?? chunk.file)
        : chunk.file;
      result.push({
        file,
        line: ref.line,
        side: ref.side,
        content: row.content,
      });
    }
  }
  const related = effect.related;
  if (related && result.length === effect.support.length) {
    const rows = full?.getFileRows(related.file);
    for (const line of [related.importLine, related.line]) {
      const row = rows?.find((item) => item.newLine === line);
      if (row) {
        result.push({
          file: related.file,
          line,
          side: "related",
          content: row.content,
        });
      }
    }
  }
  return result;
}
