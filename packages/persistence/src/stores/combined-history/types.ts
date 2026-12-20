import type { StoredCombinedResult } from "./schemas";
import type { ValueOf } from "types/utils";
import type { BriefRowId, PullRequestRowId } from "../../types";

export const ObservationKinds = {
  REQUEST: "request",
  DISCUSSION: "discussion",
} as const;
export type ObservationKind = ValueOf<typeof ObservationKinds>;
export interface HistoryTarget {
  readonly pullRequestId: PullRequestRowId;
  readonly briefId: BriefRowId;
}
export interface ObservationIdentity {
  readonly kind: ObservationKind;
  readonly reference: string;
  readonly version: string;
}
export interface Observation extends ObservationIdentity {
  readonly observedAt: Date;
  readonly author?: string;
  readonly url?: string;
  readonly text: string;
  readonly limited: boolean;
}
export type CheckSource = (source: ObservationIdentity) => Promise<boolean>;
export interface CombinedHistory {
  observeDiscussion(
    span: ObservationSpan,
    sources: readonly DiscussionObservation[],
  ): Promise<void>;
  eraseSource(
    pullRequestId: PullRequestRowId,
    reference: string,
  ): Promise<number>;
  results(
    target: HistoryTarget,
    check: CheckSource,
  ): Promise<readonly StoredCombinedResult[]>;
  observations(
    target: HistoryTarget,
    check: CheckSource,
  ): Promise<readonly Observation[]>;
}

export interface ObservationSpan {
  readonly pullRequestId: PullRequestRowId;
  readonly baseSha: string;
  readonly headSha: string;
}
export interface DiscussionObservation {
  readonly reference: string;
  readonly author?: string;
  readonly url?: string;
  readonly text: string;
  readonly limited: boolean;
}
