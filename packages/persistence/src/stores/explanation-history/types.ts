import type { StoredExplanationResult } from "./schemas";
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
export type CheckSource = (source: ObservationIdentity) => Promise<boolean>;
export interface ExplanationHistory {
  results(
    target: HistoryTarget,
    check: CheckSource,
  ): Promise<readonly StoredExplanationResult[]>;
}
