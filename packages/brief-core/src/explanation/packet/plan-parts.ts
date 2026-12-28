import { groupBy } from "./group-by";
import { keepLargest } from "./measure-lists";
import type { RequestGroup } from "./types";

/** A reply has room for eleven changes, main and smaller, so a part never lists more groups than it can explain. */
const MAX_PART_GROUPS = 10;

/** Every patch of one path. */
export interface PacketPartFile {
  readonly path: string;
  /** What its rows add to a part. */
  readonly tokens: number;
  /** What naming it adds when it is shown without its rows. */
  readonly named: number;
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

/** What one part holds, and how many parts there may be. */
interface PartRoom {
  readonly capacity: number;
  readonly most: number;
  /** What naming each group adds to a part, in the order of the groups. */
  readonly groupTokens: readonly number[];
}

/** What a part holds so far. */
interface PartSize {
  readonly tokens: number;
  /** What the files it names without their rows add, for as many as it lists. */
  readonly named: readonly number[];
  readonly places: ReadonlySet<number>;
}

const EMPTY_PART: PartSize = { tokens: 0, named: [], places: new Set() };

interface OpenPart<File extends PacketPartFile> {
  readonly entries: GroupedFile<File>[];
  size: PartSize;
}

function sum(sizes: readonly number[]): number {
  return sizes.reduce((total, size) => total + size, 0);
}

function growPart<File extends PacketPartFile>(
  { tokens, named, places }: PartSize,
  { file, groups }: GroupedFile<File>,
  { groupTokens }: PartRoom,
): PartSize {
  const added = groups.filter((place) => !places.has(place));
  const listed = sum(added.map((place) => groupTokens[place] ?? 0));
  return {
    tokens: tokens + file.tokens + listed,
    named: file.named ? keepLargest([...named, file.named]) : named,
    places: added.length ? new Set([...places, ...added]) : places,
  };
}

function fitsPart(
  { tokens, named, places }: PartSize,
  { capacity }: PartRoom,
): boolean {
  const total = tokens + sum(named);
  const fits = total <= capacity && places.size <= MAX_PART_GROUPS;
  return fits;
}

/** One part after another in reading order. A group stays whole when a part can hold it, and is cut between files when none can. */
function fillInOrder<File extends PacketPartFile>(
  grouped: readonly GroupedFile<File>[],
  room: PartRoom,
): readonly OpenPart<File>[] {
  const byHome = groupBy(grouped, ({ file, groups: [home] }) =>
    home === undefined ? file.path : home,
  );
  const grow = (start: PartSize, unit: readonly GroupedFile<File>[]) =>
    unit.reduce((size, entry) => growPart(size, entry, room), start);
  const parts: OpenPart<File>[] = [];
  const add = (unit: readonly GroupedFile<File>[]) => {
    const last = parts.at(-1);
    const grown = last && grow(last.size, unit);
    const hasRoom =
      last !== undefined && grown !== undefined && fitsPart(grown, room);
    if (hasRoom) {
      last.entries.push(...unit);
      last.size = grown;
    } else {
      parts.push({ entries: [...unit], size: grow(EMPTY_PART, unit) });
    }
  };
  for (const unit of byHome.values()) {
    const size = grow(EMPTY_PART, unit);
    const isWhole = fitsPart(size, room);
    const pieces = isWhole ? [unit] : unit.map((entry) => [entry]);
    for (const piece of pieces) {
      add(piece);
    }
  }
  return parts;
}

/** Each file, the largest first, into the first part with room for it. The parts and their files stay in reading order. */
function fillGaps<File extends PacketPartFile>(
  grouped: readonly GroupedFile<File>[],
  room: PartRoom,
): readonly OpenPart<File>[] {
  const open: OpenPart<File>[] = [];
  const homes = new Map<GroupedFile<File>, OpenPart<File>>();
  const largestFirst = grouped.toSorted(
    (first, next) => next.file.tokens - first.file.tokens,
  );
  for (const entry of largestFirst) {
    let home = open.find(({ size }) => {
      const grown = growPart(size, entry, room);
      return fitsPart(grown, room);
    });
    if (!home) {
      home = { entries: [], size: EMPTY_PART };
      open.push(home);
    }
    home.size = growPart(home.size, entry, room);
    homes.set(entry, home);
  }

  const parts = new Set<OpenPart<File>>();
  for (const entry of grouped) {
    const home = homes.get(entry);
    if (home) {
      home.entries.push(entry);
      parts.add(home);
    }
  }
  return [...parts];
}

/** In reading order with groups kept whole, unless that takes more parts than there may be. */
export function planParts<File extends PacketPartFile>(
  files: readonly File[],
  groups: readonly RequestGroup[],
  room: PartRoom,
): readonly PlannedPart<File>[] {
  const grouped = groupFiles(files, groups);
  const inOrder = fillInOrder(grouped, room);
  const parts = inOrder.length > room.most ? fillGaps(grouped, room) : inOrder;
  return parts.map(({ entries, size }) => {
    const places = [...size.places].toSorted((first, next) => first - next);
    return {
      files: entries.map(({ file }) => file),
      groups: places.flatMap((place) => groups[place] ?? []),
    };
  });
}
