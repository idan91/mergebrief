import { parseBriefAddressSearch } from "@web/features/brief/model";
import {
  conversationFilterSearch,
  parseConversationFilter,
} from "@web/features/conversation/utils";
import type { PrBriefSearch, PrSearchChange } from "./types";

/** The router decodes digits as a number; a hand-typed value may stay a string. */
function readPositiveInteger(value: unknown): number | undefined {
  let parsed = Number.NaN;
  if (typeof value === "number") {
    parsed = value;
  }
  if (typeof value === "string") {
    parsed = Number(value);
  }
  const positiveInteger = Number.isInteger(parsed) && parsed > 0;
  return positiveInteger ? parsed : undefined;
}

/**
 * The URL's search as the PR page reads it: an unknown param or an invalid
 * value is dropped, never defaulted. An unknown revision degrades to latest
 * at render, not here.
 */
export function parsePrSearch(search: Record<string, unknown>): PrBriefSearch {
  const rev = readPositiveInteger(search["rev"]);
  const thread = readPositiveInteger(search["thread"]);
  const revision: PrBriefSearch = {};

  if (rev !== undefined) {
    revision.rev = rev;
  }
  const parsed: PrBriefSearch = {
    ...revision,
    ...parseBriefAddressSearch(search),
  };
  if (thread !== undefined) {
    parsed.thread = thread;
  }

  return {
    ...parsed,
    ...conversationFilterSearch(parseConversationFilter(search)),
  };
}

/** The search with a change laid over it, read back through the vocabulary. */
export function buildPrSearch(
  current: PrBriefSearch,
  change: PrSearchChange,
): PrBriefSearch {
  const merged: Record<string, unknown> = { ...current, ...change };

  return parsePrSearch(merged);
}
