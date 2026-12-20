import type { ValueOf } from "types/utils";
import type { CombinedAnswer } from "types/combined";

export interface CombinedSource {
  readonly kind: string;
  readonly reference: string;
  readonly version: string;
  readonly observedAt: string;
  readonly limitation?: string;
}

export interface CombinedResultSummary {
  readonly current: boolean;
  readonly id: string;
  readonly baseSha: string;
  readonly headSha: string;
  readonly mergeBaseSha: string;
  readonly headIndex: number;
  readonly briefDigest: string;
  readonly packetDigest: string;
  readonly configurationDigest: string;
  readonly promptDigest: string;
  readonly filterDigest: string;
  readonly provider: string;
  readonly model: string;
  readonly effort: string;
  readonly generatedAt: string;
  readonly sources: readonly CombinedSource[];
}

export interface CombinedResult extends CombinedResultSummary {
  readonly answer: CombinedAnswer;
}

export const CombinedViewStates = {
  DISABLED: "disabled",
  ORDINARY_ONLY: "ordinary-only",
  CURRENT: "current",
  HISTORICAL: "historical",
} as const;
export type CombinedViewState = ValueOf<typeof CombinedViewStates>;
