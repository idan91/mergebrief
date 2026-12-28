import { findReplyObject } from "./find-reply-object";
import { CoverageReplySchema, ReplySchema } from "./schemas";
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

function refuse(error: AnswerFailure): AnswerParse {
  return { ok: false, error };
}

export function parseExplanationAnswer(
  reply: string,
  options?: { readonly requiresStrictGroupReferences: boolean },
): AnswerParse {
  const found = findReplyObject(reply, ["headline", "outcomes"]);
  if (!found.ok) {
    return found;
  }
  const schema = options?.requiresStrictGroupReferences
    ? CoverageReplySchema
    : ReplySchema;
  const parsed = schema.safeParse(found.value);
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
