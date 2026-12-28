import { setImmediate } from "node:timers/promises";
import type { Result } from "types/utils";
import { splitDiffByFile } from "../../diff/file-diff";
import { describeCut, dropHunks, type ShortenedDiff } from "./comparison";
import { groupBy } from "./group-by";
import { measureEntry } from "./measure-lists";
import { placeGroups, type PacketPartFile } from "./plan-parts";
import { measureInput, numberRows } from "./render";
import { fitsPatchLimits, hideUnsafeText } from "./safety";
import {
  PacketFailures,
  type ExplanationInputMeter,
  type PacketFailure,
  type RequestGroup,
  type ShortenedPatch,
} from "./types";

/** Five digits: a part is full before it holds 100,000 rows. */
const WIDEST_ROW_ID = 10_000;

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
  readonly meter: ExplanationInputMeter;
  readonly capacity: number;
  readonly groups: readonly RequestGroup[];
  /** What naming each of those groups adds, in their order. */
  readonly groupTokens: readonly number[];
  /** Measured on the part itself, with the groups it would list, for a file the estimate finds too large. */
  readonly fitsAlone: (
    file: ShownFile,
    groups: readonly RequestGroup[],
  ) => boolean;
}

/** What the rows of the patches add to a packet. */
function measureRows(
  patches: readonly ShownPatch[],
  meter: ExplanationInputMeter,
): number | undefined {
  const text = patches.map((patch) => patch.text).join("");
  const rows = text.slice(0, -1).split("\n");
  const empty = measureInput("\n", meter);
  const full = measureInput(numberRows(rows, WIDEST_ROW_ID), meter);
  const added = full && empty && full - empty + 1;
  return added;
}

function measureNames(
  patches: readonly ShownPatch[],
  meter: ExplanationInputMeter,
): number {
  const paths = patches.flatMap(({ cut }) => (cut ? [cut.path] : []));
  return paths.length ? measureEntry({ paths }, meter) : 0;
}

type ShownFileResult = Result<ShownFile, PacketFailure>;

function showFile(
  path: string,
  raw: readonly RawPatch[],
  { meter, capacity, groups, groupTokens, fitsAlone }: PacketPartRoom,
): ShownFileResult {
  const patches = raw.map(({ patch, cut }) => ({
    text: hideUnsafeText(`${patch}\n`),
    cut,
  }));
  const tokens = measureRows(patches, meter);
  if (tokens === undefined) {
    return { ok: false, error: PacketFailures.UNMEASURABLE };
  }
  const named = measureNames(patches, meter);
  const file = { path, patches, tokens, named };
  const total = groupTokens.reduce((sum, size) => sum + size, tokens + named);
  const fits = total <= capacity || fitsAlone(file, groups);
  return fits
    ? { ok: true, value: file }
    : { ok: false, error: PacketFailures.TOO_LARGE };
}

/** A file too large to scan, or for a part of its own, is named without its rows. */
function readFile(
  path: string,
  raw: readonly RawPatch[],
  room: PacketPartRoom,
): ShownFileResult {
  const isReadable = raw.every(
    ({ patch, cut }) => cut || fitsPatchLimits(patch),
  );
  if (isReadable) {
    const shown = showFile(path, raw, room);
    if (shown.ok || shown.error !== PacketFailures.TOO_LARGE) {
      return shown;
    }
  }
  const cuts = raw.map(({ patch, cut = describeCut(patch) }) => ({
    patch: dropHunks(patch),
    cut,
  }));
  return cuts.every(({ cut }) => cut)
    ? showFile(path, cuts, room)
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
  const { groups, groupTokens } = room;
  const places = placeGroups([...byPath.keys()], groups);
  const files: ShownFile[] = [];
  for (const [path, raw] of byPath) {
    const own = places.get(path) ?? [];
    const file = readFile(path, raw, {
      ...room,
      groups: own.flatMap((place) => groups[place] ?? []),
      groupTokens: own.map((place) => groupTokens[place] ?? 0),
    });
    if (!file.ok) {
      return file;
    }
    files.push(file.value);
    // oxlint-disable-next-line no-await-in-loop -- the turn between two files is the point
    await setImmediate();
  }
  return { ok: true, value: files };
}
