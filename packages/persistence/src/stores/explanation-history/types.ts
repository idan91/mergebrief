import type { StoredExplanationResult } from "./schemas";
import type { ValueOf } from "types/utils";
import type { BriefRowId, PullRequestRowId } from "../../types";

/** The stored schemas read this map, so a row resting on any other kind is never shown. */
export const ObservationKinds = {
  REQUEST: "request",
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
export interface ExplanationHistory {
  results(target: HistoryTarget): Promise<readonly StoredExplanationResult[]>;
}
