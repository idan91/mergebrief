import type { ReviewDestination } from "contract";
import { CommentAnchorKinds } from "types/comments";
import type { PublishableDraft } from "../../publish/types";

export function shapeReviewComment({
  anchor,
  body,
}: PublishableDraft): ReviewDestination {
  const filePath = anchor.file;
  if (anchor.kind === CommentAnchorKinds.FILE) {
    return { filePath, body };
  }
  const { side, startLine, endLine, startSide } = anchor;
  const comment = { filePath, body, side, startLine, endLine };
  return startSide === undefined ? comment : { ...comment, startSide };
}
