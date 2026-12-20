import type {
  CombinedAnswer,
  CombinedOutcome,
  CombinedPassage,
  Result,
  ValueOf,
} from "types";

export type PassageRequest = Pick<
  CombinedPassage,
  "kind" | "side" | "startId" | "endId"
>;
export interface ParsedOutcome extends Pick<
  CombinedOutcome,
  "id" | "title" | "explanation" | "table"
> {
  readonly first: PassageRequest;
  readonly related: readonly (PassageRequest | undefined)[];
}
export interface ParsedCombinedAnswer extends Pick<CombinedAnswer, "lead"> {
  readonly wordCount: number;
  readonly outcomes: readonly ParsedOutcome[];
}
export const AnswerFailures = {
  INVALID_ANSWER: "invalid-answer",
} as const;
export type AnswerFailure = ValueOf<typeof AnswerFailures>;
export type AnswerParse = Result<ParsedCombinedAnswer, AnswerFailure>;
