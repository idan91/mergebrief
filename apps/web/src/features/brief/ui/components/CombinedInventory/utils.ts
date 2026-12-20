import { parsePatchPaths } from "brief-core/chunk-layout";
import { formatDisplayPath } from "brief-core/hidden-chars";
import type { LineRange } from "brief-core/types";
import type { TFunction } from "i18next";

import { DiffSides, type CombinedPassage } from "types";
import {
  isAttributedGroupView,
  type BriefViewModel,
  type RiskFlag,
} from "../../../model/utils/view-model";
import type { BriefChunk } from "../../../model/types";
import { resolveGroupName } from "../../../model/utils/resolve-group-name";

import type {
  Inventory,
  InventoryDiff,
  InventoryFile,
  InventoryResult,
} from "./types";

function formatRanges(ranges: LineRange[]) {
  return ranges
    .map(({ start, end }) =>
      start === end ? String(start) : `${start}–${end}`,
    )
    .join(", ");
}

function formatChunkRanges(t: TFunction, chunk: BriefChunk) {
  const removed = formatRanges(chunk.removedRanges);
  const added = formatRanges(chunk.addedRanges);
  const before = removed && t("brief.inventory.before", { ranges: removed });
  const after = added && t("brief.inventory.after", { ranges: added });
  const labels = [before, after].filter(Boolean);
  return labels.join(" · ");
}

function makeFile(t: TFunction, path: string, patch?: string): InventoryFile {
  const label = formatDisplayPath(path);
  const file: InventoryFile = {
    path,
    label,
    search: label.toLowerCase(),
    chunks: [],
    useCount: 0,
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

function touchesPassage(chunk: BriefChunk, passage: CombinedPassage) {
  const ranges =
    passage.side === DiffSides.OLD ? chunk.removedRanges : chunk.addedRanges;
  return ranges.some(
    ({ start, end }) => start <= passage.endLine && end >= passage.startLine,
  );
}

function findPassageChunks(
  file: InventoryFile | undefined,
  passage: CombinedPassage,
) {
  return (
    file?.chunks.filter(({ chunk }) => touchesPassage(chunk, passage)) ?? []
  );
}

function matchEvidence(
  model: BriefViewModel,
  files: Map<string, InventoryFile>,
  result?: InventoryResult,
) {
  const featured = new Set<string>();
  const flagsByOutcome = new Map<string, RiskFlag[]>();
  if (result === undefined) {
    return { featured, flagsByOutcome };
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
      for (const { chunk } of findPassageChunks(file, passage)) {
        matched.add(chunk.id);
        featured.add(chunk.changeGroupId);
      }
    }
    const flags = model.flags.filter((flag) => matched.has(flag.chunkId));
    flagsByOutcome.set(outcome.id, flags);
  }
  return { featured, flagsByOutcome };
}

export function deriveInventory(
  t: TFunction,
  model: BriefViewModel,
  diff?: InventoryDiff,
  result?: InventoryResult,
): Inventory {
  const files = new Map<string, InventoryFile>();
  for (const [path, patch] of diff?.patches ?? []) {
    files.set(path, makeFile(t, path, patch));
  }
  const flagsByChunk = new Map<string, RiskFlag[]>();
  for (const flag of model.flags) {
    const flags = flagsByChunk.get(flag.chunkId) ?? [];
    flags.push(flag);
    flagsByChunk.set(flag.chunkId, flags);
  }

  let complete = diff?.complete === true;
  const entries = model.groups.map((group) => {
    const label = resolveGroupName(t, group);
    const used = new Set<string>();
    for (const chunk of group.chunks) {
      let file = files.get(chunk.file);
      if (!file) {
        complete = false;
        file = makeFile(t, chunk.file);
        files.set(chunk.file, file);
      }
      if (!used.has(chunk.file)) {
        used.add(chunk.file);
        file.useCount += 1;
      }
      const ranges = formatChunkRanges(t, chunk);
      const flags = flagsByChunk.get(chunk.id) ?? [];
      file.chunks.push({ chunk, flags, group: label, ranges });
    }
    return { group, label };
  });

  const { featured, flagsByOutcome } = matchEvidence(model, files, result);
  const groups = entries.map(({ group, label }) => {
    const attributed = isAttributedGroupView(group);
    const additional =
      result !== undefined && attributed && !featured.has(group.id);
    const summary = additional ? group.group.summary : "";
    const search = `${label}\n${summary}`.toLowerCase();
    return { group, label, additional, summary, search };
  });
  const overview = groups.filter(
    ({ additional, group }) => additional || !isAttributedGroupView(group),
  );
  return {
    groups,
    overview,
    flagsByOutcome,
    files: [...files.values()],
    complete,
  };
}
