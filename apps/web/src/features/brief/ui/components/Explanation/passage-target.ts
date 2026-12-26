import type { LineRange } from "brief-core/types";
import type { ExplanationResult } from "contract";
import { DiffSides, DraftCommentStatuses } from "types/comments";
import type { ExplanationPassage } from "types/explanation";
import { DiffLineKinds } from "types/diff-lines";
import {
  isLineCommentAnchor,
  type LineLinkTarget,
  type ReviewComment,
} from "@web/features/review/utils";
import type { DiffLine } from "@web/utils/diffTokens/types";
import type { BriefChunk } from "../../../model/types";
import type { ExplanationScope } from "../../../explanation/types";
import type { InventoryFile } from "../ChangeInventory/types";
import { touchesPassage } from "../ChangeInventory/utils";

export interface PassageSource {
  readonly chunks: readonly BriefChunk[];
  readonly files: readonly Pick<InventoryFile, "path" | "previousPath">[];
  readonly scope: Pick<ExplanationScope, "base" | "head">;
  readonly result: ExplanationResult;
}

interface ShownLines extends LineRange {
  changed: number;
}

function readLine(row: DiffLine, { side }: ExplanationPassage) {
  return side === DiffSides.OLD ? row.oldLine : row.newLine;
}

function isAtRevision(
  { scope, result }: PassageSource,
  { side, ref }: ExplanationPassage,
) {
  const expected =
    side === DiffSides.OLD ? result.mergeBaseSha : result.headSha;
  const sameScope =
    scope.base === result.baseSha && scope.head === result.headSha;
  return sameScope && ref === expected;
}

/** The chunks of the passage's file; its old lines may sit under a new name. */
function findFileChunks(
  { chunks, files }: PassageSource,
  { path, side }: ExplanationPassage,
) {
  const old = side === DiffSides.OLD;
  const named = files.filter(
    (file) => (old ? (file.previousPath ?? file.path) : file.path) === path,
  );
  const paths = new Set(named.map((file) => file.path));
  return chunks.filter((chunk) => paths.has(chunk.file));
}

/** Each unbroken run of the passage's lines, or nothing where one reads differently. */
function findShownRuns(rows: readonly DiffLine[], passage: ExplanationPassage) {
  const runs: ShownLines[] = [];
  for (const row of rows) {
    const line = readLine(row, passage);
    const outside =
      line === undefined ||
      line < passage.startLine ||
      line > passage.endLine ||
      row.origin !== undefined;
    if (outside) {
      continue;
    }
    if (row.content !== passage.lines[line - passage.startLine]) {
      return undefined;
    }
    const changed = row.kind === DiffLineKinds.CTX ? 0 : 1;
    const run = runs.at(-1);
    if (run?.end === line - 1) {
      run.end = line;
      run.changed += changed;
    } else {
      runs.push({ start: line, end: line, changed });
    }
  }
  return runs;
}

function isLonger(run: ShownLines, best: ShownLines) {
  const more = run.end - run.start - (best.end - best.start);
  return more === 0 ? run.changed > best.changed : more > 0;
}

function measureDistance(
  rows: readonly DiffLine[],
  passage: ExplanationPassage,
): number {
  let nearest = Infinity;
  for (const row of rows) {
    const line = readLine(row, passage);
    if (line !== undefined) {
      nearest = Math.min(nearest, Math.abs(line - passage.startLine));
    }
  }
  return nearest;
}

/**
 * Where a passage opens: the chunk showing most of its lines, else the
 * nearest chunk of its file, whose fold the link then opens. A chunk whose
 * lines are still loading is named by the lines it changes.
 */
export function resolvePassage(
  source: PassageSource,
  passage: ExplanationPassage,
): LineLinkTarget | undefined {
  if (!isAtRevision(source, passage)) {
    return undefined;
  }

  const { side, startLine, endLine } = passage;
  const loading: BriefChunk[] = [];
  let shown: { chunk: BriefChunk; run: ShownLines } | undefined;
  let folded: BriefChunk | undefined;
  let nearest = Infinity;
  for (const chunk of findFileChunks(source, passage)) {
    if (!chunk.diff) {
      loading.push(chunk);
      continue;
    }
    const runs = findShownRuns(chunk.diff, passage);
    if (!runs) {
      continue;
    }
    for (const run of runs) {
      if (!shown || isLonger(run, shown.run)) {
        shown = { chunk, run };
      }
    }
    const distance = measureDistance(chunk.diff, passage);
    if (distance < nearest) {
      folded = chunk;
      nearest = distance;
    }
  }

  if (shown) {
    const { start, end } = shown.run;
    return { chunkId: shown.chunk.id, side, startLine: start, endLine: end };
  }
  const chunk =
    folded ??
    loading.find((entry) => touchesPassage(entry, passage)) ??
    loading[0];
  return chunk && { chunkId: chunk.id, side, startLine, endLine };
}

export function hasPassageDraft(
  comments: readonly ReviewComment[],
  passage: ExplanationPassage,
  target: LineLinkTarget,
) {
  const from = target.startLine - passage.startLine;
  const to = target.endLine - passage.startLine + 1;
  const selectedText = passage.lines.slice(from, to).join("\n");
  return comments.some(
    ({ status, anchor }) =>
      status === DraftCommentStatuses.DRAFT &&
      isLineCommentAnchor(anchor) &&
      anchor.selectedText === selectedText &&
      anchor.chunkId === target.chunkId &&
      anchor.side === target.side &&
      (anchor.startSide ?? anchor.side) === target.side &&
      anchor.startLine === target.startLine &&
      anchor.endLine === target.endLine,
  );
}
