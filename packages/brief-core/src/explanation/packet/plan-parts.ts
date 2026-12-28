import { groupBy } from "./group-by";
import type { RequestGroup } from "./types";

/** A reply has room for eleven changes, main and smaller, so a part never lists more groups than it can explain. */
const MAX_PART_GROUPS = 10;

/** Every patch of one path. */
export interface PacketPartFile {
  readonly path: string;
  readonly tokens: number;
}

export interface PlannedPart<File extends PacketPartFile> {
  readonly files: readonly File[];
  /** The groups it explains, in reading order. */
  readonly groups: readonly RequestGroup[];
}

interface GroupedFile<File extends PacketPartFile> {
  readonly file: File;
  /** The places of the groups the file brings into its part. */
  readonly groups: readonly number[];
}

/**
 * The places of the groups each path brings into its part. A file goes with
 * the first group that changes it, so no row is sent twice. A group left with
 * no file of its own goes with the first file it shares.
 */
export function placeGroups(
  paths: readonly string[],
  groups: readonly RequestGroup[],
): ReadonlyMap<string, readonly number[]> {
  const brought = new Map<string, number[]>(paths.map((path) => [path, []]));
  for (const [place, { files: changed = [] }] of groups.entries()) {
    const shown = [...new Set(changed)].filter((path) => brought.has(path));
    const own = shown.filter((path) => !brought.get(path)?.length);
    for (const path of own.length ? own : shown.slice(0, 1)) {
      brought.get(path)?.push(place);
    }
  }
  return brought;
}

function groupFiles<File extends PacketPartFile>(
  files: readonly File[],
  groups: readonly RequestGroup[],
): readonly GroupedFile<File>[] {
  const paths = files.map(({ path }) => path);
  const brought = placeGroups(paths, groups);
  const grouped = files.map((file) => ({
    file,
    groups: brought.get(file.path) ?? [],
  }));
  return grouped.toSorted(
    ({ groups: [first = groups.length] }, { groups: [next = groups.length] }) =>
      first - next,
  );
}

function listPlaces<File extends PacketPartFile>(
  files: readonly GroupedFile<File>[],
): readonly number[] {
  const places = new Set(files.flatMap(({ groups }) => groups));
  return [...places].toSorted((first, next) => first - next);
}

/**
 * Fills one part after another in reading order. A group stays whole when a
 * part can hold it, and is cut between files when none can.
 */
export function planParts<File extends PacketPartFile>(
  files: readonly File[],
  groups: readonly RequestGroup[],
  capacity: number,
): readonly PlannedPart<File>[] {
  const fits = (part: readonly GroupedFile<File>[]) => {
    const tokens = part.reduce((total, { file }) => total + file.tokens, 0);
    const places = listPlaces(part);
    const fitsPart = tokens <= capacity && places.length <= MAX_PART_GROUPS;
    return fitsPart;
  };
  const grouped = groupFiles(files, groups);
  const byHome = groupBy(grouped, ({ file, groups: [home] }) =>
    home === undefined ? file.path : home,
  );
  const parts: GroupedFile<File>[][] = [];
  const add = (unit: readonly GroupedFile<File>[]) => {
    const last = parts.at(-1);
    const hasRoom = last !== undefined && fits([...last, ...unit]);
    if (hasRoom) {
      last.push(...unit);
    } else {
      parts.push([...unit]);
    }
  };
  for (const unit of byHome.values()) {
    const pieces = fits(unit) ? [unit] : unit.map((file) => [file]);
    for (const piece of pieces) {
      add(piece);
    }
  }
  return parts.map((part) => ({
    files: part.map(({ file }) => file),
    groups: listPlaces(part).flatMap((place) => groups[place] ?? []),
  }));
}
