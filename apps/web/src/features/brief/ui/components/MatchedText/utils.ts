/** Where a match sits in the text as written. */
export interface TextMatchRange {
  readonly start: number;
  readonly end: number;
}

/** The first place `match`, in lower case, is found in `text`. */
export function findMatchRange(
  text: string,
  match: string,
): TextMatchRange | undefined {
  const start = text.toLowerCase().indexOf(match);
  if (match === "" || start === -1) {
    return undefined;
  }

  return {
    start: findWrittenOffset(text, start),
    end: findWrittenOffset(text, start + match.length),
  };
}

/** A letter such as "İ" gets longer in lower case, so offsets there differ. */
function findWrittenOffset(text: string, loweredOffset: number): number {
  let lowered = 0;
  let written = 0;
  for (const letter of text) {
    if (lowered >= loweredOffset) {
      break;
    }
    lowered += letter.toLowerCase().length;
    written += letter.length;
  }
  return written;
}
