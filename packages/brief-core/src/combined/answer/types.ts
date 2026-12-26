import type {
  CombinedAnswer,
  CombinedCheck,
  CombinedOutcome,
  CombinedPassage,
  CombinedSmallerChange,
  Result,
  ValueOf,
} from "types";

/** The rows a reply points at. The reader works out the kind from the code itself. */
export type PassageRequest = Pick<
  CombinedPassage,
  "side" | "startId" | "endId" | "label"
>;

/** `undefined` marks a request the reply made but wrote badly. */
export interface ParsedOutcome extends Pick<
  CombinedOutcome,
  "title" | "explanation" | "how" | "visual"
> {
  readonly first: PassageRequest | undefined;
  readonly related: readonly (PassageRequest | undefined)[];
}

export interface ParsedCheck extends Pick<CombinedCheck, "text"> {
  readonly outcome?: ParsedOutcome;
}

export interface ParsedSmallerChange extends Omit<
  CombinedSmallerChange,
  "passage"
> {
  readonly passage: PassageRequest | undefined;
}

export interface ParsedCombinedAnswer extends Pick<
  CombinedAnswer,
  "headline" | "type" | "area" | "why" | "terms" | "flow"
> {
  readonly check?: ParsedCheck;
  readonly outcomes: readonly ParsedOutcome[];
  readonly smaller: readonly ParsedSmallerChange[];
}

/** Every reason a reply is refused, by its reader here or by the evidence check after it. */
export const AnswerFailures = {
  REPLY_TOO_LONG: "reply-too-long",
  NO_JSON: "no-json",
  NO_HEADLINE: "no-headline",
  NO_OUTCOMES: "no-outcomes",
  INVALID_PACKET: "invalid-packet",
  NO_VERIFIED_PASSAGE: "no-verified-passage",
} as const;
export type AnswerFailure = ValueOf<typeof AnswerFailures>;
export type AnswerParse = Result<ParsedCombinedAnswer, AnswerFailure>;
