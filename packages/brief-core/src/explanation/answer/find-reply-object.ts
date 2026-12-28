import { findJsonObject } from "generators/json-object";
import type { Result } from "types/utils";
import { dropStrayClosers } from "./drop-stray-closers";
import { AnswerFailures, type AnswerFailure } from "./types";

const MAX_REPLY_CHARS = 65_536;

/** The object of a reply that has one of `keys`. Without them a cut-off reply would be read from one of its own items. */
export function findReplyObject(
  reply: string,
  keys: readonly string[],
): Result<unknown, AnswerFailure> {
  if (reply.length > MAX_REPLY_CHARS) {
    return { ok: false, error: AnswerFailures.REPLY_TOO_LONG };
  }
  const isReply = (value: unknown) => {
    const hasReplyKey =
      typeof value === "object" &&
      value !== null &&
      keys.some((key) => key in value);
    return hasReplyKey;
  };
  const value =
    findJsonObject(reply, isReply) ??
    findJsonObject(dropStrayClosers(reply), isReply);
  return { ok: true, value };
}
