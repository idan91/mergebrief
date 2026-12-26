import type { RequestGroup } from "./types";

/** A `[TICKET-1]` and a `fix(area):` in front of a title name no change. */
const TITLE_LEAD = /^\s*(?:\[[^\][]*\]\s*)*(?:[a-z]+(?:\([^()]*\))?!?:)?/iu;
const WORD = /[\p{L}\p{N}]+/gu;
const MIN_WORD_CHARS = 4;
/** "explain" and "explanation" share this much. */
const STEM_CHARS = 5;
/** One shared word, such as "change", says too little. */
const MIN_SHARED_WORDS = 2;
const CLOSE_CALL = 1;

const LINKING_WORDS: ReadonlySet<string> = new Set([
  "after",
  "before",
  "each",
  "every",
  "from",
  "into",
  "only",
  "over",
  "than",
  "that",
  "their",
  "them",
  "then",
  "they",
  "this",
  "when",
  "while",
  "with",
  "without",
]);

function listStems(text: string): Set<string> {
  const words = text.toLowerCase().match(WORD) ?? [];
  const telling = words.filter(
    (word) => word.length >= MIN_WORD_CHARS && !LINKING_WORDS.has(word),
  );
  return new Set(
    telling.map((word) => word.replace(/s$/u, "").slice(0, STEM_CHARS)),
  );
}

/**
 * The numbers, from one, of the change groups the title is about: the group
 * that shares the most words with it, and any close to that. None when the
 * title is too vague to say.
 */
export function listTitleChanges(
  title: string,
  groups: readonly RequestGroup[],
): readonly number[] {
  const wanted = [...listStems(title.replace(TITLE_LEAD, ""))];
  const scores = groups.map(({ title: name, summary }) => {
    const stems = listStems(`${name} ${summary}`);
    return wanted.filter((stem) => stems.has(stem)).length;
  });
  const best = Math.max(0, ...scores);
  const enough = Math.max(MIN_SHARED_WORDS, best - CLOSE_CALL);
  return scores.flatMap((score, index) => (score >= enough ? [index + 1] : []));
}
