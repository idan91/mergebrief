const CODE = /(?<code>(?<!`)(?<ticks>`+)(?!`).*?(?<!`)\k<ticks>(?!`))/u;
// An index next to a call, `handlers[name](event)`, is code and stays whole.
const LINK =
  /!?\[(?<kept>[^[\]]*)\]\((?:[a-zA-Z][a-zA-Z0-9+.-]*:|[/#])[^()]*\)/u;
// Marks count only around whole words, so `a * b`, `**/*.ts` and `*args` stay.
const STARS =
  /(?<![\p{L}\p{N}*_/\\.])(?<mark>\*{1,3})(?=[\p{L}\p{N}`"'“‘(])(?<kept>(?:`[^`]*`|[^*`])+)(?<!\s)\k<mark>(?![\p{L}\p{N}*/]|\.[\p{L}\p{N}])/u;
// Two underscores need a space between them, so `__init__` stays.
const UNDERSCORES =
  /(?<![\p{L}\p{N}_/\\.])(?<mark>_|__(?=[^_]*\s))(?=[\p{L}\p{N}`"'“‘(])(?<kept>(?:`[^`]*`|[^_`])+)(?<!\s)\k<mark>(?![\p{L}\p{N}_/]|\.[\p{L}\p{N}])/u;
// "# of seats" is a label, not a heading.
const HEADING = /^[ \t]*(?:#(?!\s+of\b)|#{2,6})[ \t]+(?=\S)/gmu;

function skipCode(mark: RegExp): RegExp {
  return new RegExp(`${CODE.source}|${mark.source}`, "gu");
}

/** One pass per mark; the second pass over stars reaches the outer of two nested pairs. */
const PASSES = [LINK, UNDERSCORES, STARS, STARS].map(skipCode);

export function dropHeadingMarks(text: string): string {
  return text.replace(HEADING, "");
}

/** Drops the marks of links, images, bold and italic from one line; code in backticks stays as written. */
export function dropInlineMarks(line: string): string {
  let plain = line;
  for (const pass of PASSES) {
    plain = plain.replace(pass, "$<code>$<kept>");
  }
  return plain;
}
