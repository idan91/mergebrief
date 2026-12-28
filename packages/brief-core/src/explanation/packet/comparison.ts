import {
  DIFF_FILE_HEADER_LEAD,
  HUNK_LEAD,
} from "../../diff/chunk-layout/consts";
import { parsePatchPaths } from "../../diff/chunk-layout/logic/header-paths";
import { splitDiffByFile } from "../../diff/file-diff";
import {
  isAddedRow,
  isRemovedRow,
  parsePatchRows,
  type PatchRow,
} from "../../diff/patch-rows";
import { isKindChange, isQuotable, isWholeFile } from "./headers";
import type {
  ExplanationPacketInput,
  PacketSourceRow,
  ShortenedPatch,
} from "./types";

const COMMIT_SHA = /^(?!0{40})[0-9a-f]{40}$/;

export function hasComparison(input: ExplanationPacketInput): boolean {
  const { baseSha, mergeBaseSha, headSha, diff } = input;
  const pinned = [baseSha, mergeBaseSha, headSha].every((ref) =>
    COMMIT_SHA.test(ref),
  );
  const whole = diff.startsWith(DIFF_FILE_HEADER_LEAD) && diff.endsWith("\n");
  const distinct = headSha !== baseSha && headSha !== mergeBaseSha;
  const valid = pinned && distinct && whole && input.complete;
  return valid;
}

export interface PacketComparison {
  /** The rows the packet shows, in order. */
  readonly rows: readonly string[];
  readonly sourceMap: ReadonlyMap<number, PacketSourceRow>;
  readonly shortened: readonly ShortenedPatch[];
  /** Original identities for matching the brief's groups only. */
  readonly hiddenPaths: ReadonlySet<string>;
  /** Every path the patches change, by its new name. */
  readonly files: readonly string[];
}

/** The counts cover every row of the patches, shown or not. */
export interface PatchReading extends PacketComparison {
  readonly additions: number;
  readonly deletions: number;
}

function countRows(rows: readonly PatchRow[]): Omit<ShortenedPatch, "path"> {
  return {
    added: rows.filter(isAddedRow).length,
    removed: rows.filter(isRemovedRow).length,
  };
}

/** What a cut leaves to say about a patch. None for one with rows that cannot be accounted for. */
export function describeCut(patch: string): ShortenedPatch | undefined {
  const paths = parsePatchPaths(patch);
  const isWhole = paths && isWholeFile(patch.split("\n"), paths);
  return isWhole
    ? { path: paths.post, ...countRows(parsePatchRows(patch)) }
    : undefined;
}

/** Counts that differ from the patch's own mean the brief left rows out, so the file stays whole. */
function findShortened(
  files: readonly ShortenedPatch[],
  patch: string,
): ShortenedPatch | undefined {
  const post = parsePatchPaths(patch)?.post;
  const listed = files.filter(({ path }) => path === post);
  const cut = listed.length ? describeCut(patch) : undefined;
  return listed.find(
    (file) => file.added === cut?.added && file.removed === cut.removed,
  );
}

export function dropHunks(patch: string): string {
  const first = patch.indexOf(`\n${HUNK_LEAD}`);
  return first < 0 ? patch : patch.slice(0, first);
}

export interface ShortenedDiff {
  readonly diff: string;
  /** What was cut, by the place of its patch in the diff. */
  readonly cuts: ReadonlyMap<number, ShortenedPatch>;
}

/** Cuts the generated files first, so their size never counts against the rest. */
export function shortenDiff({
  diff,
  shortened: files = [],
}: ExplanationPacketInput): ShortenedDiff {
  const cuts = new Map<number, ShortenedPatch>();
  const whole = diff.startsWith(DIFF_FILE_HEADER_LEAD) && diff.endsWith("\n");
  if (!files.length || !whole) {
    return { diff, cuts };
  }
  const patches = splitDiffByFile(diff.slice(0, -1)).map(({ patch }, index) => {
    const cut = findShortened(files, patch);
    if (!cut) {
      return patch;
    }
    cuts.set(index, cut);
    return dropHunks(patch);
  });
  return { diff: `${patches.join("\n")}\n`, cuts };
}

/** Every row is counted, shown or not. A row no passage could quote stays out of the map. */
export function readPatches({
  diff,
  cuts,
}: ShortenedDiff): PatchReading | undefined {
  const patches = splitDiffByFile(diff.slice(0, -1));
  const sourceMap = new Map<number, PacketSourceRow>();
  const files = new Set<string>();
  const rows: string[] = [];
  const shortened: ShortenedPatch[] = [];
  let additions = 0;
  let deletions = 0;
  let previous: readonly string[] = [];
  for (const [index, { patch }] of patches.entries()) {
    const paths = parsePatchPaths(patch);
    if (!paths) {
      return undefined;
    }
    const lines = patch.split("\n");
    const cut = cuts.get(index);
    const repeated = files.has(paths.post) && !isKindChange(previous, lines);
    if (repeated || (!cut && !isWholeFile(lines, paths))) {
      return undefined;
    }
    files.add(paths.post);
    previous = lines;

    const patchRows = parsePatchRows(patch);
    const { added, removed } = cut ?? countRows(patchRows);
    additions += added;
    deletions += removed;
    if (cut) {
      shortened.push({ ...cut, path: paths.post });
    } else if (isQuotable(lines, paths)) {
      const firstId = rows.length + 1;
      for (const { patchLine, ...source } of patchRows) {
        sourceMap.set(firstId + patchLine, {
          oldPath: paths.pre,
          newPath: paths.post,
          ...source,
        });
      }
    }
    for (const line of lines) {
      rows.push(line);
    }
  }
  return {
    rows,
    sourceMap,
    shortened,
    hiddenPaths: new Set([...cuts.values()].map(({ path }) => path)),
    files: [...files],
    additions,
    deletions,
  };
}

type ComparisonTotals = Pick<
  ExplanationPacketInput,
  "expectedFileCount" | "additions" | "deletions"
>;

/** Whether the readings together hold every file and changed line of the pull request. */
export function matchesTotals(
  readings: readonly PatchReading[],
  { expectedFileCount, additions, deletions }: ComparisonTotals,
): boolean {
  const sum = (count: (reading: PatchReading) => number) =>
    readings.reduce((total, reading) => total + count(reading), 0);
  const matches =
    sum((reading) => reading.files.length) === expectedFileCount &&
    sum((reading) => reading.additions) === additions &&
    sum((reading) => reading.deletions) === deletions;
  return matches;
}

export function readComparison(
  input: ExplanationPacketInput,
  cuts: ShortenedDiff["cuts"],
): PacketComparison | undefined {
  const reading = hasComparison(input)
    ? readPatches({ diff: input.diff, cuts })
    : undefined;
  const isComplete = reading && matchesTotals([reading], input);
  return isComplete ? reading : undefined;
}
