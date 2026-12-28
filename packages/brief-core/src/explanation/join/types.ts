import type {
  ExplanationAnswer,
  ExplanationOutcome,
  ExplanationSection,
  ExplanationSmallerChange,
} from "types/explanation";
import type { ParsedExplanationOpening } from "../answer/types";
import type { PacketCoverage } from "../packet/types";

interface PartPoint {
  /** The place of the part it came from, from one. */
  readonly part: number;
}

/** One change the parts explained. A reply names it by its place in the list, from one. */
export type ExplanationPoint = PartPoint &
  (
    | { readonly outcome: ExplanationOutcome }
    | { readonly smaller: ExplanationSmallerChange }
  );

export interface ParsedJoinSection extends ExplanationSection {
  /** The numbers of its points, as the reply gave them. */
  readonly points: readonly number[];
}

export interface ParsedJoinReply extends ParsedExplanationOpening {
  readonly check?: { readonly text: string; readonly point?: number };
  readonly sections: readonly ParsedJoinSection[];
}

export interface ExplanationJoinInput extends Pick<ExplanationAnswer, "type"> {
  readonly reply: string;
  /** The checked answers of the parts, in reading order. */
  readonly answers: readonly ExplanationAnswer[];
  /** What those parts held. */
  readonly explained: readonly PacketCoverage[];
  /** What the parts without an answer held. */
  readonly missing: readonly PacketCoverage[];
}
