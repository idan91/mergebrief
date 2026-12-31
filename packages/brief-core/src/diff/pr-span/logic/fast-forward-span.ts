import type { Mutable } from "types/utils";
import { parsePatchPaths } from "../../chunk-layout/logic/header-paths";
import { splitDiffByFile } from "../../file-diff";
import { parseHunkSpans, type FileHunkSpans, type HunkSpan } from "../../remap";
import { IDENTITY_SPAN } from "../consts";
import type { FastForwardSpanInput, PrSpan } from "../types";

interface BetweenHeadsEntry {
  readonly renamed: boolean;
  readonly prevPath: string;
  readonly path: string;
  readonly hunks: readonly HunkSpan[];
}

function readBetweenHeadsEntries(diff: string): BetweenHeadsEntry[] {
  return splitDiffByFile(diff).map(({ file, patch }) => {
    const paths = parsePatchPaths(patch);
    const prevPath = paths?.pre ?? file;
    const path = paths?.post ?? file;
    // A range cannot stay on a path that moved; a file with no hunks (binary, mode-only) cannot place one.
    const hunks = prevPath === path ? parseHunkSpans(patch) : [];
    const renamed =
      prevPath !== path &&
      /^rename from /m.test(patch) &&
      /^rename to /m.test(patch);
    return { prevPath, path, hunks, renamed };
  });
}

function readPrPaths(newPrDiff: string): string[] {
  return splitDiffByFile(newPrDiff).map(
    ({ file, patch }) => parsePatchPaths(patch)?.post ?? file,
  );
}

/**
 * The revision span of a fast-forward over an unmoved merge base: every
 * change between the heads is the PR's own, so the between-heads diff is
 * the span, filtered and unfiltered alike. A new-head PR file it does not
 * touch is unchanged and keeps an identity hop entry; a path the push
 * renamed away is zero-hunk whatever else lands on it.
 */
export function buildFastForwardSpan(input: FastForwardSpanInput): PrSpan {
  const entries = readBetweenHeadsEntries(input.betweenHeadsDiff);
  const hop = new Map<string, FileHunkSpans>();
  const pathsByPrevPath = new Map<string, string[]>();
  for (const entry of entries) {
    hop.set(entry.prevPath, { file: entry.prevPath, hunks: entry.hunks });
    const sharers = pathsByPrevPath.get(entry.prevPath) ?? [];
    sharers.push(entry.path);
    pathsByPrevPath.set(entry.prevPath, sharers);
  }
  for (const entry of entries) {
    if (entry.prevPath !== entry.path) {
      hop.set(entry.prevPath, { file: entry.prevPath, hunks: [] });
    }
  }

  const changedFiles = entries.map((entry) => entry.path);
  const changed = new Set(changedFiles);
  const unchangedFiles = readPrPaths(input.newPrDiff).filter(
    (path) => !changed.has(path),
  );
  for (const path of unchangedFiles) {
    if (!hop.has(path)) {
      hop.set(path, { file: path, hunks: [IDENTITY_SPAN] });
    }
  }

  const hopEntries = [...hop.values()];
  // One merge base under both heads: an untouched file's base side did not move.
  const unchanged = new Set(unchangedFiles);
  const oldSideHop = hopEntries.map((entry) => {
    const isPlaced = unchanged.has(entry.file) && entry.hunks.length > 0;
    return { file: entry.file, hunks: isPlaced ? [IDENTITY_SPAN] : [] };
  });
  const unpairableFiles = hopEntries
    .filter((entry) => entry.hunks.length === 0)
    .flatMap((entry) => pathsByPrevPath.get(entry.file) ?? []);
  const diff = entries.length === 0 ? "" : input.betweenHeadsDiff;
  const span: Mutable<PrSpan> = {
    changedFiles,
    unchangedFiles,
    unpairableFiles,
    filteredDiff: diff,
    unfilteredDiff: diff,
    hop: hopEntries,
    oldSideHop,
    isUnchanged: entries.length === 0,
  };
  const verified = new Set<string>();
  const destinations = new Set<string>();
  for (const { prevPath, path, renamed } of entries) {
    const unique =
      pathsByPrevPath.get(prevPath)?.length === 1 && !destinations.has(path);
    if (renamed && unique) {
      verified.add(path);
    } else {
      verified.delete(path);
    }
    destinations.add(path);
  }
  if (verified.size) {
    span.evidenceExclusions = unpairableFiles.filter(
      (path) => !verified.has(path),
    );
  }
  return span;
}
