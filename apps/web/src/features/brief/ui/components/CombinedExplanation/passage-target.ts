import type { CombinedResult } from "contract";
import { DiffSides, DraftCommentStatuses } from "types/comments";
import type { CombinedPassage } from "types/combined";
import {
  isLineCommentAnchor,
  type LineLinkTarget,
  type ReviewComment,
} from "@web/features/review/utils";
import type { BriefChunk } from "../../../model/types";
import type { CombinedScope } from "../../../combined/types";

type Revision = Pick<CombinedScope, "base" | "head">;

function containsPassage(chunk: BriefChunk, passage: CombinedPassage) {
  if (chunk.file !== passage.path || !chunk.diff) {
    return false;
  }
  let index = 0;
  for (const row of chunk.diff) {
    const number = passage.side === DiffSides.OLD ? row.oldLine : row.newLine;
    if (
      number === undefined ||
      number < passage.startLine ||
      number > passage.endLine
    ) {
      continue;
    }
    if (
      row.origin !== undefined ||
      number !== passage.startLine + index ||
      row.content !== passage.lines[index]
    ) {
      return false;
    }
    index++;
  }
  return (
    index === passage.lines.length &&
    index === passage.endLine - passage.startLine + 1
  );
}

export function resolvePassage(
  chunks: readonly BriefChunk[],
  scope: Revision,
  result: CombinedResult,
  passage: CombinedPassage,
): LineLinkTarget | undefined {
  const { ref, side, startLine, endLine } = passage;
  const expected =
    side === DiffSides.OLD ? result.mergeBaseSha : result.headSha;
  if (
    scope.base !== result.baseSha ||
    scope.head !== result.headSha ||
    ref !== expected
  ) {
    return undefined;
  }
  let target: LineLinkTarget | undefined;
  for (const chunk of chunks) {
    if (!containsPassage(chunk, passage)) {
      continue;
    }
    if (target) {
      return undefined;
    }
    target = { chunkId: chunk.id, side, startLine, endLine };
  }
  return target;
}

export function hasPassageDraft(
  comments: readonly ReviewComment[],
  passage: CombinedPassage,
  target: LineLinkTarget,
) {
  const selectedText = passage.lines.join("\n");
  return comments.some(
    ({ status, anchor }) =>
      status === DraftCommentStatuses.DRAFT &&
      isLineCommentAnchor(anchor) &&
      anchor.selectedText === selectedText &&
      anchor.file === passage.path &&
      anchor.chunkId === target.chunkId &&
      anchor.side === target.side &&
      (anchor.startSide ?? anchor.side) === target.side &&
      anchor.startLine === target.startLine &&
      anchor.endLine === target.endLine,
  );
}
