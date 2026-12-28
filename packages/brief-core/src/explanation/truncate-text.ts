const TRAILING_HIGH_SURROGATE = /[\uD800-\uDBFF]$/;
const ELLIPSIS = "…";

/** Cuts at a word where one is near, and marks the cut. */
export function truncateText(text: string, max: number): string {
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
