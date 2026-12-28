import { parsePatchPaths } from "brief-core/chunk-layout";
import { formatDisplayPath } from "brief-core/hidden-chars";
import type { LineRange } from "brief-core/types";
import type { TFunction } from "i18next";

import {
  DiffSides,
  type ChangeGroupCategory,
  type ExplanationPassage,
} from "types";
import {
  getCategoryLabel,
  type BriefViewModel,
  type GroupView,
  type RiskFlag,
} from "../../../model/utils/view-model";
import type { BriefChunk } from "../../../model/types";
import { resolveGroupName } from "../../../model/utils/resolve-group-name";

import { resolveDominantCategory } from "../BriefView/utils";
import type { Inventory, InventoryFile, InventoryResult } from "./types";

/** Counts each changed line once: two chunks of a file can hold the same one. */
function countChangedLines(ranges: LineRange[]): number {
  let last = 0;
  let total = 0;
  for (const { start, end } of ranges.toSorted(compareStarts)) {
    const from = Math.max(start, last + 1);
    total += Math.max(0, end - from + 1);
    last = Math.max(last, end);
  }
  return total;
}

function compareStarts(first: LineRange, second: LineRange): number {
  return first.start - second.start;
}

function makeFile(t: TFunction, path: string, patch?: string): InventoryFile {
  const label = formatDisplayPath(path);
  const slash = label.lastIndexOf("/");
  const file: InventoryFile = {
    path,
    label,
    name: label.slice(slash + 1),
    folder: label.slice(0, Math.max(slash, 0)),
    search: label.toLowerCase(),
    chunks: [],
    groups: [],
    added: 0,
    deleted: 0,
  };
  if (patch === undefined) {
    return file;
  }

  const paths = parsePatchPaths(patch);
  const hunk = patch.indexOf("\n@@");
  const header = hunk === -1 ? patch : patch.slice(0, hunk);
  const renamed = paths !== undefined && paths.pre !== path;
  if (renamed) {
    const source = formatDisplayPath(paths.pre);
    const copied = /^copy from /m.test(header);
    file.copied = copied;
    file.previousPath = paths.pre;
    file.origin = copied
      ? t("brief.inventory.copied", { path: source })
      : t("brief.inventory.renamed", { path: source });
    file.search += `\n${source.toLowerCase()}`;
  }
  if (/^(Binary files |GIT binary patch)/m.test(header)) {
    file.note = t("brief.inventory.binary");
  } else if (hunk === -1) {
    file.note = t("brief.diff.noContentChanges");
  }
  return file;
}

/** Whether the chunk changes a line of the passage, known before its rows load. */
export function touchesPassage(
  chunk: BriefChunk,
  passage: ExplanationPassage,
): boolean {
  const ranges =
    passage.side === DiffSides.OLD ? chunk.removedRanges : chunk.addedRanges;
  return ranges.some(
    ({ start, end }) => start <= passage.endLine && end >= passage.startLine,
  );
}

function findPassageChunks(
  file: InventoryFile | undefined,
  passage: ExplanationPassage,
) {
  return file?.chunks.filter((chunk) => touchesPassage(chunk, passage)) ?? [];
}

function matchFlags(
  model: BriefViewModel,
  files: Map<string, InventoryFile>,
  result?: InventoryResult,
) {
  const flagsByOutcome = new Map<string, RiskFlag[]>();
  if (result === undefined) {
    return flagsByOutcome;
  }

  const oldFiles = new Map<string, InventoryFile | undefined>();
  for (const file of files.values()) {
    if (file.copied) {
      continue;
    }
    const path = file.previousPath ?? file.path;
    const ambiguous = oldFiles.has(path);
    oldFiles.set(path, ambiguous ? undefined : file);
  }

  for (const outcome of result.answer.outcomes) {
    const matched = new Set<string>();
    for (const passage of [outcome.first, ...outcome.related]) {
      const old = passage.side === DiffSides.OLD;
      const ref = old ? result.mergeBaseSha : result.headSha;
      if (passage.ref !== ref) {
        continue;
      }
      const file = (old ? oldFiles : files).get(passage.path);
      for (const chunk of findPassageChunks(file, passage)) {
        matched.add(chunk.id);
      }
    }
    const flags = model.flags.filter((flag) => matched.has(flag.chunkId));
    flagsByOutcome.set(outcome.id, flags);
  }
  return flagsByOutcome;
}

export function deriveInventory(
  t: TFunction,
  model: BriefViewModel,
  /** Each changed file's patch, from the whole diff; absent until it loads. */
  filePatches?: ReadonlyMap<string, string>,
  result?: InventoryResult,
): Inventory {
  const files = new Map<string, InventoryFile>();
  for (const [path, patch] of filePatches ?? []) {
    files.set(path, makeFile(t, path, patch));
  }
  let complete = filePatches !== undefined;
  for (const group of model.groups) {
    const title = resolveGroupName(t, group);
    for (const chunk of group.chunks) {
      let file = files.get(chunk.file);
      if (!file) {
        complete = false;
        file = makeFile(t, chunk.file);
        files.set(chunk.file, file);
      }
      if (file.groups.at(-1)?.id !== group.id) {
        const ordinal = group.index + 1;
        file.groups.push({ id: group.id, ordinal, title, chunkId: chunk.id });
      }
      file.chunks.push(chunk);
    }
  }
  for (const file of files.values()) {
    const added = file.chunks.flatMap((chunk) => chunk.addedRanges);
    const removed = file.chunks.flatMap((chunk) => chunk.removedRanges);
    file.added = countChangedLines(added);
    file.deleted = countChangedLines(removed);
  }

  return {
    groups: model.groups,
    flagsByOutcome: matchFlags(model, files, result),
    files: [...files.values()],
    complete,
  };
}

/** The files a search finds, those named for it ahead of those only stored under it. */
export function findFiles(
  files: readonly InventoryFile[],
  term: string,
): InventoryFile[] {
  const found = files.filter((file) => file.search.includes(term));
  const named = found.filter((file) => isNamedFor(file, term));
  const placed = found.filter((file) => !isNamedFor(file, term));
  return [...named, ...placed];
}

function isNamedFor(file: InventoryFile, term: string): boolean {
  return file.name.toLowerCase().includes(term);
}

/** The change groups a search finds, by title or by the kind of change shown on the row. */
export function findGroups(
  t: TFunction,
  groups: readonly GroupView[],
  dominants: Readonly<Record<string, ChangeGroupCategory>>,
  term: string,
): GroupView[] {
  return groups.filter((group) => {
    const category = resolveDominantCategory(dominants, group);
    const kind = category === undefined ? "" : getCategoryLabel(t, category);
    const text = `${resolveGroupName(t, group)}\n${kind}`;
    return text.toLowerCase().includes(term);
  });
}
