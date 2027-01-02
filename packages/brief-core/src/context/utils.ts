const HIGH_SURROGATE_MIN = 0xd800;
const HIGH_SURROGATE_MAX = 0xdbff;

/**
 * At most `maxUnits` UTF-16 units of `text`, never ending on a lone high
 * surrogate: the model API refuses a string that does.
 */
export function truncateToCodeUnits(text: string, maxUnits: number): string {
  if (maxUnits <= 0) {
    return "";
  }
  if (text.length <= maxUnits) {
    return text;
  }
  const lastKept = text.charCodeAt(maxUnits - 1);
  const splitsPair =
    lastKept >= HIGH_SURROGATE_MIN && lastKept <= HIGH_SURROGATE_MAX;
  if (splitsPair) {
    return text.slice(0, maxUnits - 1);
  }
  return text.slice(0, maxUnits);
}

export const NOT_FOUND = -1;

export type ForwardFinder = (from: number) => number;

/**
 * A search asked at rising positions. A hit still ahead is the answer again,
 * and a miss holds for every later position, so text
 * full of openers that never close costs one scan, not one each.
 */
function createForwardFinder(search: ForwardFinder): ForwardFinder {
  let hit = NOT_FOUND;
  let missedFrom = Number.POSITIVE_INFINITY;
  return (from) => {
    if (from >= missedFrom) {
      return NOT_FOUND;
    }
    if (hit < from) {
      hit = search(from);
      missedFrom = hit === NOT_FOUND ? from : missedFrom;
    }
    return hit;
  };
}

/** Where `pattern`, which must be global, next matches in `text`, asked at rising positions. */
export function createPatternFinder(
  pattern: RegExp,
  text: string,
): ForwardFinder {
  return createForwardFinder((from) => {
    pattern.lastIndex = from;
    return pattern.exec(text)?.index ?? NOT_FOUND;
  });
}
