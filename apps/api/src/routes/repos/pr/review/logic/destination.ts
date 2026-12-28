import type { ReviewDestination } from "contract";
import type { DraftAnchor } from "persistence";
import { CommentAnchorKinds } from "types/comments";
import type { PublishableDraft } from "../../publish/types";

function shapeDestination(
  anchor: DraftAnchor,
  body: string,
): ReviewDestination {
  const filePath = anchor.file;
  if (anchor.kind === CommentAnchorKinds.FILE) {
    return { filePath, body };
  }
  const { side, startLine, endLine, startSide } = anchor;
  const comment = { filePath, body, side, startLine, endLine };
  return startSide === undefined ? comment : { ...comment, startSide };
}

export function shapeReviewComment(draft: PublishableDraft): ReviewDestination {
  return shapeDestination(draft.anchor, draft.body);
}
