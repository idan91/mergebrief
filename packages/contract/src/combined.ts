import type { CombinedAnswer, CombinedAttemptState } from "types/combined";

export interface CombinedSource {
  readonly kind: string;
  readonly reference: string;
  readonly version: string;
  readonly observedAt: string;
  readonly limitation?: string;
}

export interface CombinedResult {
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
  readonly answer: CombinedAnswer;
}

export interface CombinedResponse {
  readonly enabled: boolean;
  readonly canRequest: boolean;
  readonly current?: CombinedResult;
  readonly attempt?: {
    readonly id: string;
    readonly state: CombinedAttemptState;
    readonly startedAt: string;
  };
  readonly limitation?: string;
}
