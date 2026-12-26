import type { CombinedAnswer, CombinedPassage, Result, ValueOf } from "types";
import type { AnswerFailure } from "../answer";
import type { PatchRow } from "../../diff/patch-rows";
import type { DiffHeaderPaths } from "../../diff/chunk-layout/types";

export interface CombinedSource extends Pick<CombinedPassage, "ref" | "path"> {
  readonly text: string;
}

// The request owner supplies the digest and refs together from the same
// immutable attempt. The neutral packet itself carries no revision identity.
export interface CombinedReadInput {
  readonly packet: string;
  readonly packetSha256: string;
  readonly base: string;
  readonly head: string;
  readonly files: readonly CombinedSource[];
  readonly response: string;
}

export const EvidenceFailures = {
  INVALID_PACKET: "invalid-packet",
  NO_VERIFIED_PASSAGE: "no-verified-passage",
} as const;
export type EvidenceFailure = ValueOf<typeof EvidenceFailures>;
export type CombinedRead = Result<
  CombinedAnswer,
  AnswerFailure | EvidenceFailure
>;

export interface EvidenceRow extends PatchRow {
  readonly paths: DiffHeaderPaths;
}

export interface EvidenceContext {
  readonly input: CombinedReadInput;
  /** Rows already cited by the same outcome. */
  readonly used: Set<number>;
  readonly analyses: Map<CombinedSource, SourceAnalysis | undefined>;
  readonly rows: ReadonlyMap<number, EvidenceRow>;
}

export interface StatementRange {
  readonly start: number;
  readonly end: number;
}

export interface SourceAnalysis {
  readonly statements?: readonly StatementRange[][];
  readonly lines: readonly string[];
  readonly syntax: ReadonlySet<number>;
}
