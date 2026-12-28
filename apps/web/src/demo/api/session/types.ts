import type {
  DispositionPayload,
  DraftCommentPayload,
  ReclassificationPayload,
} from "contract";
import type { ReviewOutcome } from "types";
import type { SavedItem } from "types/reviews";

/** One span's session as the demo holds it in the tab. */
export interface DemoSessionRecord {
  materialized: boolean;
  reviewOutcome: ReviewOutcome;
  draftComments: DraftCommentPayload[];
  readMarks: Set<string>;
  reclassifications: Map<string, ReclassificationPayload>;
  dispositions: Map<string, DispositionPayload>;
  savedItems: Map<string, SavedItem>;
}

/** The `(base, head)` a session write and read name. */
export interface DemoSessionSpan {
  readonly base: string;
  readonly head: string;
}
