import type {
  ExplanationAnswer,
  ExplanationCheck,
  ExplanationOutcome,
  ExplanationPassage,
  ExplanationSmallerChange,
  ExplanationVisual,
  PicturesVisual,
  Result,
  ValueOf,
} from "types";

/** The rows a reply points at. The reader works out the kind from the code itself. */
export type PassageRequest = Pick<
  ExplanationPassage,
  "side" | "startId" | "endId" | "label"
>;

/** The numbers a reply gives for two of the listed pictures. */
export interface ParsedPictures extends Pick<
  PicturesVisual,
  "kind" | "caption"
> {
  readonly before?: number;
  readonly after: number;
}

export type ParsedVisual =
  | Exclude<ExplanationVisual, PicturesVisual>
  | ParsedPictures;

/** `undefined` marks a request the reply made but wrote badly. */
export interface ParsedOutcome extends Pick<
  ExplanationOutcome,
  "title" | "explanation" | "how"
> {
  /** The number of the change group the outcome says it explains. */
  readonly entry?: number;
  readonly visual?: ParsedVisual;
  readonly first: PassageRequest | undefined;
  readonly related: readonly (PassageRequest | undefined)[];
}

export interface ParsedCheck extends Pick<ExplanationCheck, "text"> {
  readonly outcome?: ParsedOutcome;
}

export interface ParsedSmallerChange extends Omit<
  ExplanationSmallerChange,
  "passage"
> {
  readonly entry?: number;
  readonly passage: PassageRequest | undefined;
}

export type ParsedExplanationOpening = Pick<
  ExplanationAnswer,
  "headline" | "type" | "area" | "why" | "terms"
>;

export interface ParsedExplanationAnswer
  extends ParsedExplanationOpening, Pick<ExplanationAnswer, "flow"> {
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
export type AnswerParse = Result<ParsedExplanationAnswer, AnswerFailure>;
