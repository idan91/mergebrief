import { findJsonObject } from "generators/json-object";
import { dropStrayClosers } from "./drop-stray-closers";
import { ReplySchema } from "./schemas";
import { AnswerFailures, type AnswerFailure, type AnswerParse } from "./types";

export {
  EXPLANATION_FILTER,
  EXPLANATION_FILTER_SHA256,
  EXPLANATION_LIMITS,
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
  SPLIT_EXPLANATION_LIMITS,
} from "./consts";
export { askForTitle, keepsTitle, missesTitle } from "./title-gap";
export {
  AnswerFailures,
  type AnswerFailure,
  type ParsedExplanationAnswer,
  type ParsedOutcome,
  type ParsedVisual,
  type PassageRequest,
} from "./types";

const MAX_REPLY_CHARS = 65_536;

function refuse(error: AnswerFailure): AnswerParse {
  return { ok: false, error };
}

// Without this a cut-off reply would be read from one of its own outcomes.
function isReply(value: unknown): boolean {
  const named = typeof value === "object" && value !== null;
  return named && ("headline" in value || "outcomes" in value);
}

export function parseExplanationAnswer(reply: string): AnswerParse {
  if (reply.length > MAX_REPLY_CHARS) {
    return refuse(AnswerFailures.REPLY_TOO_LONG);
  }
  const found =
    findJsonObject(reply, isReply) ??
    findJsonObject(dropStrayClosers(reply), isReply);
  const parsed = ReplySchema.safeParse(found);
  if (!parsed.success) {
    return refuse(AnswerFailures.NO_JSON);
  }
  if (!parsed.data.headline) {
    return refuse(AnswerFailures.NO_HEADLINE);
  }
  if (!parsed.data.outcomes.length) {
    return refuse(AnswerFailures.NO_OUTCOMES);
  }
  return { ok: true, value: parsed.data };
}
