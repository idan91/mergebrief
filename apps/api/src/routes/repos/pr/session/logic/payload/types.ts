import type { DraftAnchor } from "persistence";
import type { AnchorStatus, DraftCommentStatus } from "types/comments";
import type { SessionPayload } from "contract";

/** The row fields a draft payload is shaped from, either side of materialization. */
export interface DraftCommentSource {
  readonly id: bigint;
  readonly anchor: DraftAnchor;
  readonly body: string;
  readonly status: DraftCommentStatus;
  readonly anchorStatus: AnchorStatus | null;
}

/** The lists a payload carries, before materialization is accounted for. */
export type SessionWork = Omit<
  SessionPayload,
  "materialized" | "carriedFrom" | "attention"
>;
