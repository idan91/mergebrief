import type { PreviewReviewBody, PreviewReviewResponse } from "contract";
import type {
  SubmitReviewResult,
  SubmitReviewResultKinds,
} from "../utils/types";

type PreviewFailure = Exclude<
  SubmitReviewResult,
  { kind: typeof SubmitReviewResultKinds.SUBMITTED }
>;

export type PreviewResult =
  | { ok: true; value: PreviewReviewResponse }
  | { ok: false; error: PreviewFailure };
export type PreviewReviewAction = (
  input: PreviewReviewBody,
) => Promise<PreviewResult>;

import type { UnknownValue } from "@web/utils/open-enum/types";
import type { DiffSide, ReviewOutcome } from "types";

interface PublishedComment extends Omit<
  PreviewReviewResponse["comments"][number],
  "side" | "startSide"
> {
  readonly startSide?: DiffSide | UnknownValue;
  readonly side?: DiffSide | UnknownValue;
}
export interface ReviewPublicationData extends Omit<
  PreviewReviewResponse,
  "previewId" | "outcome" | "comments"
> {
  readonly outcome: ReviewOutcome | UnknownValue;
  readonly comments: readonly PublishedComment[];
}
