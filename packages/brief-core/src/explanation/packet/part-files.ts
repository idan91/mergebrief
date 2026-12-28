import { setImmediate } from "node:timers/promises";
import type { Result } from "types/utils";
import { parsePatchPaths } from "../../diff/chunk-layout/logic/header-paths";
import { splitDiffByFile } from "../../diff/file-diff";
import { describeCut, dropHunks, type ShortenedDiff } from "./comparison";
import { groupBy } from "./group-by";
import type { PacketListSizes } from "./measure-lists";
import {
  fitsFile,
  MAX_PART_GROUPS,
  placeGroups,
  type PacketPartFile,
} from "./plan-parts";
import { fitsPatchLimits, hideUnsafeText } from "./safety";
import {
  PacketFailures,
  type PacketFailure,
  type RequestGroup,
  type ShortenedPatch,
} from "./types";

interface RawPatch {
  readonly patch: string;
  readonly cut: ShortenedPatch | undefined;
}

export interface ShownPatch extends Pick<RawPatch, "cut"> {
  /** Safe to show, down to its last line end. */
  readonly text: string;
}

export interface ShownFile extends PacketPartFile {
  readonly patches: readonly ShownPatch[];
}

/** The most one part holds, and how its size is counted. */
export interface PacketPartRoom {
  readonly measure: (text: string) => number;
  readonly most: number;
  readonly capacity: number;
  readonly groups: readonly RequestGroup[];
  readonly lists: PacketListSizes;
  /** Measured on the part itself, with the groups it would list, for a file the estimate finds too large. */
  readonly fitsAlone: (
    file: ShownFile,
    groups: readonly RequestGroup[],
  ) => boolean;
}

type ShownFileResult = Result<ShownFile, PacketFailure>;

function showFile(
  path: string,
  raw: readonly RawPatch[],
  room: PacketPartRoom,
  own: readonly number[],
): ShownFileResult {
  const patches = raw.map(({ patch, cut }) => {
    const text = hideUnsafeText(`${patch}\n`);
    const post = cut && parsePatchPaths(text)?.post;
    const masked = cut && post ? { ...cut, path: post } : cut;
    return { text, cut, masked };
  });

  const text = patches.map((patch) => patch.text).join("");
  const bytes = room.measure(text);
  if (!Number.isSafeInteger(bytes)) {
    return { ok: false, error: PacketFailures.UNMEASURABLE };
  }

  const rows = text.split("\n").length - 1;
  const cuts = patches.flatMap(({ masked }) => masked ?? []);
  const named = room.lists.measureFiles(cuts);
  const file = { path, patches, bytes, rows, named };
  const groups = own.flatMap((place) => room.groups[place] ?? []);
  const fits = fitsFile(file, own, room) || room.fitsAlone(file, groups);
  return fits
    ? { ok: true, value: file }
    : { ok: false, error: PacketFailures.TOO_LARGE };
}

/** A file too large to scan, or for a part of its own, is named without its rows. */
function readFile(
  path: string,
  raw: readonly RawPatch[],
  room: PacketPartRoom,
  own: readonly number[],
): ShownFileResult {
  const isReadable = raw.every(
    ({ patch, cut }) => cut || fitsPatchLimits(patch),
  );
  if (isReadable) {
    const shown = showFile(path, raw, room, own);
    if (shown.ok || shown.error !== PacketFailures.TOO_LARGE) {
      return shown;
    }
  }
  const cuts = raw.map(({ patch, cut = describeCut(patch) }) => ({
    patch: dropHunks(patch),
    cut,
  }));
  return cuts.every(({ cut }) => cut)
    ? showFile(path, cuts, room, own)
    : { ok: false, error: PacketFailures.INVALID_COMPARISON };
}

/** Hiding the secrets of a large diff takes seconds, so other work gets a turn after each file. */
export async function readFiles(
  { diff, cuts }: ShortenedDiff,
  room: PacketPartRoom,
): Promise<Result<readonly ShownFile[], PacketFailure>> {
  const patches = splitDiffByFile(diff.slice(0, -1)).map(
    ({ file, patch }, index) => ({ file, patch, cut: cuts.get(index) }),
  );
  const byPath = groupBy(patches, ({ file }) => file);
  const { groups } = room;
  const places = placeGroups([...byPath.keys()], groups);
  const files: ShownFile[] = [];
  for (const [path, raw] of byPath) {
    const own = places.get(path)?.slice(0, MAX_PART_GROUPS) ?? [];
    const file = readFile(path, raw, room, own);
    if (!file.ok) {
      return file;
    }
    files.push(file.value);
    // oxlint-disable-next-line no-await-in-loop -- the turn between two files is the point
    await setImmediate();
  }
  return { ok: true, value: files };
}
