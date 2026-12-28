import { countExtraDigits, type PacketListSizes } from "./measure-lists";
import { REQUEST_LIMITS } from "./request";
import type { RequestGroup } from "./types";

/** A reply has room for eleven changes, main and smaller, so a part never lists more groups than it can explain. */
export const MAX_PART_GROUPS = 10;
const FIRST_DIGIT_AND_SPACE = 2;

/** Every patch of one path. */
export interface PacketPartFile {
  readonly path: string;
  /** What its rows add to a part. */
  readonly bytes: number;
  readonly rows: number;
  /** What naming it adds when it is shown without its rows. */
  readonly named: readonly number[];
}

export interface PlannedPart<File extends PacketPartFile> {
  readonly files: readonly File[];
  readonly groupLimit?: number;
  /** The groups it explains, in reading order. */
  readonly groups: readonly RequestGroup[];
}

interface GroupedFile<File extends PacketPartFile> {
  readonly file: File;
  readonly order: number;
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
  const sorted = grouped.toSorted(
    ({ groups: [first = groups.length] }, { groups: [next = groups.length] }) =>
      first - next,
  );
  return sorted.map((entry, order) => ({ ...entry, order }));
}

/** What one part holds, and how many parts there may be. */
interface PartRoom {
  readonly capacity: number;
  readonly most: number;
  readonly lists: PacketListSizes;
}

/** What a part holds so far. */
interface PartSize {
  readonly bytes: number;
  readonly rows: number;
  /** What the files it names without their rows add, for as many as it lists. */
  readonly named: readonly { order: number; bytes: number }[];
  readonly places: ReadonlySet<number>;
}

const EMPTY_PART: PartSize = {
  bytes: 0,
  rows: 0,
  named: [],
  places: new Set(),
};

interface OpenPart<File extends PacketPartFile> {
  entries: GroupedFile<File>[];
  size: PartSize;
}

function growPart<File extends PacketPartFile>(
  { bytes, rows, named, places }: PartSize,
  { file, groups, order }: GroupedFile<File>,
  { lists }: PartRoom,
): PartSize {
  const added = groups
    .slice(0, MAX_PART_GROUPS)
    .filter((place) => !places.has(place));
  const listed = added.reduce(
    (sum, place) => sum + (lists.groups[place] ?? 0),
    0,
  );
  const cuts = file.named.map((size) => ({ order, bytes: size }));

  // Gap filling visits files by size. The request lists the first cuts in reading order.
  const shown = cuts.length
    ? [...named, ...cuts]
        .toSorted((first, next) => first.order - next.order)
        .slice(0, REQUEST_LIMITS.SHORTENED_FILES)
    : named;
  return {
    bytes: bytes + file.bytes + listed,
    rows: rows + file.rows,
    named: shown,
    places: added.length ? new Set([...places, ...added]) : places,
  };
}

function measurePart(
  { bytes, rows, named, places }: PartSize,
  { lists }: PartRoom,
): number {
  const extraDigits = countExtraDigits(places.size);
  const groups = places.size ? lists.groupLabel + extraDigits : 0;
  const files = named.length
    ? named.reduce((sum, entry) => sum + entry.bytes, lists.fileLabel)
    : 0;
  const numbered = rows * FIRST_DIGIT_AND_SPACE + countExtraDigits(rows);
  const total = bytes + numbered + groups + files;
  return total;
}

function fitsPart(size: PartSize, room: PartRoom): boolean {
  const fits =
    size.places.size <= MAX_PART_GROUPS &&
    measurePart(size, room) <= room.capacity;
  return fits;
}

export function fitsFile(
  file: PacketPartFile,
  groups: readonly number[],
  room: PartRoom,
): boolean {
  const size = growPart(EMPTY_PART, { file, groups, order: 0 }, room);
  const bytes = measurePart(size, room);
  return bytes <= room.capacity;
}

type PartUnit<File extends PacketPartFile> = readonly GroupedFile<File>[];

function addFiles<File extends PacketPartFile>(
  size: PartSize,
  unit: PartUnit<File>,
  room: PartRoom,
): PartSize {
  return unit.reduce((grown, entry) => growPart(grown, entry, room), size);
}

/** Files have one place in reading order but may belong to several groups. */
function keepGroups<File extends PacketPartFile>(
  grouped: PartUnit<File>,
  groups: readonly RequestGroup[],
  room: PartRoom,
): readonly PartUnit<File>[] {
  const byPath = new Map<string, PartUnit<File>>();
  for (const entry of grouped) {
    byPath.set(entry.file.path, [entry]);
  }

  for (const { files = [] } of groups) {
    const units = new Set<PartUnit<File>>();
    for (const path of files) {
      const unit = byPath.get(path);
      if (unit) {
        units.add(unit);
      }
    }
    if (units.size < 2) {
      continue;
    }
    const joined = [...units].flat();
    const size = addFiles(EMPTY_PART, joined, room);
    if (fitsPart(size, room)) {
      for (const { file } of joined) {
        byPath.set(file.path, joined);
      }
    }
  }

  const unique = new Set(byPath.values());
  return [...unique].map((unit) =>
    unit.toSorted((first, next) => first.order - next.order),
  );
}

function fillInOrder<File extends PacketPartFile>(
  units: readonly PartUnit<File>[],
  room: PartRoom,
): readonly OpenPart<File>[] {
  const parts: OpenPart<File>[] = [];
  for (const unit of units) {
    const last = parts.at(-1);
    const grown = last && addFiles(last.size, unit, room);
    const hasRoom = last && grown && fitsPart(grown, room);
    if (hasRoom) {
      last.entries.push(...unit);
      last.size = grown;
    } else {
      parts.push({
        entries: [...unit],
        size: addFiles(EMPTY_PART, unit, room),
      });
    }
  }
  return parts;
}

/** Try the largest units first, then put the parts and their files back in reading order. */
function fillGaps<File extends PacketPartFile>(
  units: readonly PartUnit<File>[],
  room: PartRoom,
): readonly OpenPart<File>[] {
  const open: OpenPart<File>[] = [];
  const sized = units.map((unit) => {
    const size = addFiles(EMPTY_PART, unit, room);
    return { unit, size, bytes: measurePart(size, room) };
  });
  const largestFirst = sized.toSorted(
    (first, next) => next.bytes - first.bytes,
  );
  for (const { unit, size } of largestFirst) {
    const home = open.find((part) => {
      const grown = addFiles(part.size, unit, room);
      return fitsPart(grown, room);
    });
    if (home) {
      home.size = addFiles(home.size, unit, room);
      home.entries.push(...unit);
    } else {
      open.push({ entries: [...unit], size });
    }
  }

  for (const part of open) {
    part.entries = part.entries.toSorted(
      (first, next) => first.order - next.order,
    );
  }
  return open.toSorted(
    (first, next) =>
      (first.entries[0]?.order ?? 0) - (next.entries[0]?.order ?? 0),
  );
}

function packParts<File extends PacketPartFile>(
  grouped: PartUnit<File>,
  groups: readonly RequestGroup[],
  room: PartRoom,
): readonly OpenPart<File>[] {
  const units = keepGroups(grouped, groups, room);
  const ordered = fillInOrder(units, room);
  if (ordered.length <= room.most) {
    return ordered;
  }
  const intact = fillGaps(units, room);
  const alreadySeparate = units.length === grouped.length;
  if (alreadySeparate || intact.length <= room.most) {
    return intact;
  }
  const singles = grouped.map((entry) => [entry]);
  return fillGaps(singles, room);
}

export function planParts<File extends PacketPartFile>(
  files: readonly File[],
  groups: readonly RequestGroup[],
  room: PartRoom,
): readonly PlannedPart<File>[] {
  const grouped = groupFiles(files, groups);
  const parts = packParts(grouped, groups, room);
  return parts.map(({ entries, size }) => {
    const listed = [...size.places].toSorted((first, next) => first - next);
    const overflow = entries.flatMap((entry) =>
      entry.groups.slice(MAX_PART_GROUPS),
    );
    const places = [...listed, ...overflow];
    return {
      files: entries.map(({ file }) => file),
      groupLimit: MAX_PART_GROUPS,
      groups: places.flatMap((place) => groups[place] ?? []),
    };
  });
}
