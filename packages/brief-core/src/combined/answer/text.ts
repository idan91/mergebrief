import { z } from "zod/v4";
import { stripHiddenCharacters } from "../../hidden-chars";

// An index next to a call, `handlers[name](event)`, is code and stays whole.
const MARKDOWN_LINK = /!?\[([^[\]]*)\]\((?:[a-z][a-z0-9+.-]*:|[/#])[^()]*\)/giu;
const TRAILING_HIGH_SURROGATE = /[\uD800-\uDBFF]$/;
const ELLIPSIS = "…";

function truncateText(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const cut = text.slice(0, max - ELLIPSIS.length);
  const space = cut.lastIndexOf(" ");
  const kept =
    space > max / 2
      ? cut.slice(0, space)
      : cut.replace(TRAILING_HIGH_SURROGATE, "");
  return kept + ELLIPSIS;
}

function cleanText(text: string, max: number): string {
  const spaced = text.toWellFormed().replace(/\s+/gu, " ");
  const visible = stripHiddenCharacters(spaced);
  const plain = visible.replace(MARKDOWN_LINK, "$1").replace(/ {2,}/gu, " ");
  return truncateText(plain.trim(), max);
}

/** Text a reader can see, on one line and within `max`. Blank text fails. */
export function buildTextSchema(max: number) {
  return z
    .union([z.string(), z.number()])
    .transform((value) => cleanText(String(value), max))
    .pipe(z.string().min(1));
}
