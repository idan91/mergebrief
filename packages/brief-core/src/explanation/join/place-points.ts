import { MIN_PLACED_SHARE } from "./consts";
import type { ParsedJoinSection } from "./types";

type PointPlaces = ReadonlyMap<number, ParsedJoinSection>;

/** By point, the first section that names it. Numbers of no point are left out. */
function readPlaces(
  sections: readonly ParsedJoinSection[],
  count: number,
): PointPlaces {
  const places = new Map<number, ParsedJoinSection>();
  for (const section of sections) {
    for (const point of section.points) {
      const isOpen = point <= count && !places.has(point);
      if (isOpen) {
        places.set(point, section);
      }
    }
  }
  return places;
}

function findNearest(
  places: PointPlaces,
  point: number,
  count: number,
): ParsedJoinSection | undefined {
  for (let distance = 0; distance < count; distance++) {
    const near = places.get(point - distance) ?? places.get(point + distance);
    if (near) {
      return near;
    }
  }
  return undefined;
}

/**
 * The section of each of `count` points. One the reply forgot goes with the
 * nearest point it placed, most often of the same part. `undefined` when it
 * placed too few to trust.
 */
export function placePoints(
  sections: readonly ParsedJoinSection[],
  count: number,
): readonly (ParsedJoinSection | undefined)[] | undefined {
  const places = readPlaces(sections, count);
  const placedTooFew = places.size < count * MIN_PLACED_SHARE;
  if (placedTooFew) {
    return undefined;
  }
  return Array.from({ length: count }, (_, index) =>
    findNearest(places, index + 1, count),
  );
}
