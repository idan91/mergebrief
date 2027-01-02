import type { ReviewComment } from "../utils/comments";
import type { Disposition } from "./disposition";
import type { ReviewSessionState } from "./store";

/**
 * The part of the session the Receipt builder reads, Sets flattened to
 * arrays. The session itself lives on the server, never in browser storage.
 */
export interface SessionSnapshot {
  dispositions: Record<string, Disposition>;
  reclassifiedGroupIds: string[];
  reviewedChunkIds: string[];
  reviewComments: ReviewComment[];
}

export function serializeSnapshot(
  state: Pick<
    ReviewSessionState,
    "dispositions" | "reclassifiedGroups" | "reviewedChunks" | "reviewComments"
  >,
): SessionSnapshot {
  return {
    dispositions: state.dispositions,
    reclassifiedGroupIds: [...state.reclassifiedGroups],
    reviewedChunkIds: [...state.reviewedChunks],
    reviewComments: state.reviewComments,
  };
}
