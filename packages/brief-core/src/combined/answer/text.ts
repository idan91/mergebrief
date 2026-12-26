import { z } from "zod/v4";
import { stripHiddenCharacters } from "../../hidden-chars";
import { dropHeadingMarks, dropInlineMarks } from "./plain-text";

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
  const body = dropHeadingMarks(text.toWellFormed());
  const spaced = body.replace(/\s+/gu, " ");
  const visible = stripHiddenCharacters(spaced);
  const plain = dropInlineMarks(visible).replace(/ {2,}/gu, " ");
  return truncateText(plain.trim(), max);
}

/** Text a reader can see, without Markdown marks, on one line and within `max`. Blank text fails. */
export function buildTextSchema(max: number) {
  return z
    .union([z.string(), z.number()])
    .transform((value) => cleanText(String(value), max))
    .pipe(z.string().min(1));
}
