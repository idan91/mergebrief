import { findJsonObject } from "generators/json-object";
import { dropStrayClosers } from "./drop-stray-closers";
import { ReplySchema } from "./schemas";
import { AnswerFailures, type AnswerFailure, type AnswerParse } from "./types";

export {
  COMBINED_FILTER,
  COMBINED_FILTER_SHA256,
  COMBINED_LIMITS,
  COMBINED_PROMPT,
  COMBINED_PROMPT_SHA256,
} from "./consts";
export { askForTitle, keepsTitle, missesTitle } from "./title-gap";
export {
  AnswerFailures,
  type AnswerFailure,
  type ParsedCombinedAnswer,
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

export function parseCombinedAnswer(reply: string): AnswerParse {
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
