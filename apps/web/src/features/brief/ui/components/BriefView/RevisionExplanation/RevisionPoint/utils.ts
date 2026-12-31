import { splitInlineCode } from "@web/components/InlineCodeText/utils";

const sentences =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "sentence" })
    : undefined;

export interface RevisionPointText {
  headline: string;
  detail?: string;
}

export function splitRevisionPoint(text: string): RevisionPointText {
  const parts = splitInlineCode(text);
  const prose = parts
    .map((part) =>
      part.code ? `\`${"x".repeat(part.text.length)}\`` : part.text,
    )
    .join("");
  const first = sentences?.segment(prose).containing(0);
  const end = first?.segment.length;
  if (!end || end === text.length) {
    return { headline: text };
  }
  return { headline: text.slice(0, end).trimEnd(), detail: text.slice(end) };
}
