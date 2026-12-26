import { z } from "zod/v4";
import { stripHiddenCharacters } from "../../hidden-chars";
import { truncateText } from "../truncate-text";
import { dropHeadingMarks, dropInlineMarks } from "./plain-text";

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
