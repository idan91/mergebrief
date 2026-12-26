import {
  AnswerFailures,
  type AnswerFailure,
} from "brief-core/explanation-answer";
import { ExplanationFailureReasons } from "generators/explanation";
import type { ValueOf } from "types/utils";
import {
  findOutputSecret,
  type OutputSecret,
} from "../generate/logic/output-secret";
import type { ExplanationDeps } from "./types";

type RefusalReason = ValueOf<typeof ExplanationFailureReasons> | AnswerFailure;

const HEX_RADIX = 16;
const UNICODE_ESCAPE = /\\u([0-9a-f]{4})/giu;
const CHARACTER_ESCAPE = /\\(["\\/])/gu;

const rejections = new Set<RefusalReason>(Object.values(AnswerFailures));

/** The reply as a JSON reader would see its strings, even where the reply does not parse. */
function decodeEscapes(reply: string): string {
  const characters = reply.replace(UNICODE_ESCAPE, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, HEX_RADIX)),
  );
  return characters.replace(CHARACTER_ESCAPE, "$1");
}

/** Keeps the reply for diagnosis and says why the attempt failed. A reply holding a secret is never kept. */
export function rejectReply(
  id: string,
  reply: string,
  reason: RefusalReason,
  secrets: readonly OutputSecret[],
  deps: Pick<ExplanationDeps, "keepRejected">,
): RefusalReason {
  if (!rejections.has(reason)) {
    return reason;
  }
  if (findOutputSecret([reply, decodeEscapes(reply)], secrets)) {
    return ExplanationFailureReasons.OUTPUT_SECRET;
  }
  deps.keepRejected(id, { raw: reply, error: reason });
  return reason;
}
