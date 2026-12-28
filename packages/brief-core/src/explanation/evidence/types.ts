import type { PacketCoverage } from "../packet/types";
import type { ExplanationAnswer, ExplanationPassage, Result } from "types";
import type { ExplanationChangeType } from "types/explanation";
import type { AnswerFailure } from "../answer";
import type { PatchRow } from "../../diff/patch-rows";
import type { DiffHeaderPaths } from "../../diff/chunk-layout/types";

export interface ExplanationSource extends Pick<
  ExplanationPassage,
  "ref" | "path"
> {
  readonly text: string;
}

// The request owner supplies the digest and refs together from the same
// immutable attempt. The neutral packet itself carries no revision identity.
export interface ExplanationReadInput {
  readonly packet: string;
  readonly packetSha256: string;
  readonly base: string;
  readonly head: string;
  readonly files: readonly ExplanationSource[];
  /** The Media keys of the pictures the packet lists, in its order. */
  readonly pictures: readonly string[];
  /** The paths of the files whose rows the packet leaves out. */
  readonly shortened?: readonly string[] | undefined;
  /** The kind of change the title names, which settles it over the reply. */
  readonly type?: ExplanationChangeType | undefined;
  readonly covers?: PacketCoverage;
  readonly response: string;
}

export type ExplanationRead = Result<ExplanationAnswer, AnswerFailure> & {
  readonly explained?: PacketCoverage;
};

export interface EvidenceRow extends PatchRow {
  readonly paths: DiffHeaderPaths;
}

export interface EvidenceContext {
  readonly input: ExplanationReadInput;
  /** Rows already cited by the same outcome. */
  readonly used: Set<number>;
  readonly analyses: Map<ExplanationSource, SourceAnalysis>;
  readonly rows: ReadonlyMap<number, EvidenceRow>;
}

export interface SourceAnalysis {
  readonly lines: readonly string[];
  readonly syntax: ReadonlySet<number>;
}
