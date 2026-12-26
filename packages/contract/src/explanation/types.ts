import type { ValueOf } from "types/utils";
import type { ExplanationAnswer } from "types/explanation";

export interface ExplanationSource {
  readonly kind: string;
  readonly reference: string;
  readonly version: string;
  readonly observedAt: string;
  readonly limitation?: string;
}

export interface ExplanationResultSummary {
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
  readonly sources: readonly ExplanationSource[];
}

export interface ExplanationResult extends ExplanationResultSummary {
  readonly answer: ExplanationAnswer;
}

export const ExplanationViewStates = {
  DISABLED: "disabled",
  ORDINARY_ONLY: "ordinary-only",
  CURRENT: "current",
  HISTORICAL: "historical",
} as const;
export type ExplanationViewState = ValueOf<typeof ExplanationViewStates>;
