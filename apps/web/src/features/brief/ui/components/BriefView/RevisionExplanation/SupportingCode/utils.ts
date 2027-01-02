import {
  formatDisplayDiffLine,
  formatDisplayPath,
} from "brief-core/hidden-chars";
import type { DiffLine } from "@web/utils/diffTokens/types";
import {
  splitUnifiedDiffByFile,
  parsePatchPaths,
} from "brief-core/chunk-layout";
import type { BriefChunk, ComparisonMarks } from "../../../../../model/types";
import type { LineLinkTarget } from "@web/features/review/utils";
import { DiffSides } from "types/comments";
import { DiffLineKinds } from "types";
import type { RevisionEffect } from "brief-core/types";
import {
  createFileRowsCache,
  type FileRowsCache,
} from "../../../../../model/file-rows/cache";
import type { RevisionPresentation } from "../../../../../model/comparison/revision-explanation";

export interface EvidenceLine {
  file: string;
  line: number;
  side: "old" | "new" | "related";
  content: string;
  excerpt: { startLine: number; lines: string[] };
}

const CONTEXT_LINES = 4;
const MAX_CONTEXT_LINE_CHARS = 512;

function readExcerpt(
  source: readonly DiffLine[],
  anchor: DiffLine,
  line: number,
) {
  const index = source.indexOf(anchor);
  const old = anchor.kind === DiffLineKinds.DEL;
  function matches(offset: number) {
    const row = source[index + offset];
    if (!row || row.kind !== anchor.kind) {
      return false;
    }
    if (row.content.length > MAX_CONTEXT_LINE_CHARS || !row.content.trim()) {
      return false;
    }
    const number = old ? row.oldLine : row.newLine;
    return number === line + offset;
  }
  let before = 0;
  let after = 0;
  while (before < CONTEXT_LINES && matches(-before - 1)) {
    before++;
  }
  while (after < CONTEXT_LINES && matches(after + 1)) {
    after++;
  }
  const lines = source.slice(index - before, index + after + 1);
  return { startLine: line - before, lines: lines.map((row) => row.content) };
}

function readLocalAddition(
  narrative: RevisionPresentation["narrative"],
  file: string,
  line: number,
  full: FileRowsCache | undefined,
  review: EvidenceSource | undefined,
) {
  const marks = review?.marks;
  const matches =
    narrative &&
    marks &&
    marks.baselineLabel === "previous-brief" &&
    marks.headSha === narrative.headSha &&
    marks.baselineSha === narrative.prevHeadSha;
  if (!matches) {
    return undefined;
  }
  const marked = marks.files.some(
    (entry) =>
      entry.file === file &&
      entry.addedRanges.some(
        (range) => range.start <= line && line <= range.end,
      ),
  );
  if (!marked) {
    return undefined;
  }
  const cached = full?.getFileRows(file);
  if (cached) {
    return cached;
  }
  return review.chunks
    .filter((chunk) => chunk.file === file)
    .flatMap((chunk) => chunk.diff ?? []);
}

function indexEvidenceSpan(diff: string) {
  const patches = splitUnifiedDiffByFile(diff);
  return { diff, patches, rows: createFileRowsCache(patches) };
}

export function createEvidenceSpanReader() {
  let current: ReturnType<typeof indexEvidenceSpan> | undefined;
  return (diff: string) => {
    if (current?.diff !== diff) {
      current = indexEvidenceSpan(diff);
    }
    return current;
  };
}

export function readEvidence(
  view: Pick<RevisionPresentation, "narrative" | "delta">,
  effect: RevisionEffect,
  diff: string | undefined,
  full: FileRowsCache | undefined,
  review?: EvidenceSource,
): EvidenceLine[] {
  const readSpan = review?.readSpan ?? createEvidenceSpanReader();
  const span = diff === undefined ? undefined : readSpan(diff);
  const patches = span?.patches;
  const chunks = view.narrative?.chunks ?? view.delta?.chunks ?? [];
  const result: EvidenceLine[] = [];
  for (const ref of effect.support) {
    const matches = chunks.filter((chunk) => chunk.id === ref.chunkId);
    const [chunk] = matches;
    if (!chunk || matches.length !== 1) {
      continue;
    }
    const removed = ref.side === "old";
    const ranges = removed ? chunk.removedRanges : chunk.addedRanges;
    if (
      !ranges.some((range) => range.start <= ref.line && range.end >= ref.line)
    ) {
      continue;
    }
    const patch = patches?.get(chunk.file);
    let source;
    if (patch) {
      source = span?.rows.getFileRows(chunk.file);
    } else if (!patches && view.narrative && !removed) {
      source = readLocalAddition(
        view.narrative,
        chunk.file,
        ref.line,
        full,
        review,
      );
    } else if (!patches) {
      source = view.delta?.chunks.find(
        (entry) => entry.id === ref.chunkId,
      )?.diff;
    }
    if (!source) {
      continue;
    }
    const rows = source.filter((row) =>
      removed
        ? row.kind === DiffLineKinds.DEL && row.oldLine === ref.line
        : row.kind === DiffLineKinds.ADD && row.newLine === ref.line,
    );
    const [row] = rows;
    if (row && rows.length === 1) {
      const file =
        removed && patch
          ? (parsePatchPaths(patch)?.pre ?? chunk.file)
          : chunk.file;
      result.push({
        file,
        line: ref.line,
        side: ref.side,
        excerpt: readExcerpt(source, row, ref.line),
        content: row.content,
      });
    }
  }
  const related = effect.related;
  if (related && result.length === effect.support.length) {
    const rows = full?.getFileRows(related.file);
    for (const line of [related.importLine, related.line]) {
      const row = rows?.find((item) => item.newLine === line);
      if (row) {
        result.push({
          file: related.file,
          line,
          side: "related",
          excerpt: { startLine: line, lines: [row.content] },
          content: row.content,
        });
      }
    }
  }
  return result;
}

interface EvidenceSource {
  readSpan?: ReturnType<typeof createEvidenceSpanReader> | undefined;
  marks?: ComparisonMarks | null | undefined;
  chunks: readonly BriefChunk[];
}

export interface EvidenceReview extends EvidenceSource {
  marksPending?: boolean;
  open: (target: LineLinkTarget, title: string) => void;
}

export function findReviewTarget(
  row: EvidenceLine,
  chunks: readonly BriefChunk[],
  full: FileRowsCache | undefined,
): LineLinkTarget | undefined {
  if (row.side !== "new") {
    return undefined;
  }
  const owners = chunks.filter(
    (chunk) =>
      chunk.file === row.file &&
      chunk.addedRanges.some(
        ({ start, end }) => start <= row.line && row.line <= end,
      ),
  );
  const [owner] = owners;
  if (!owner || owners.length !== 1) {
    return undefined;
  }
  const rows = full?.getFileRows(row.file) ?? owner.diff;
  const matches = rows?.filter(
    (entry) => entry.kind === DiffLineKinds.ADD && entry.newLine === row.line,
  );
  if (matches?.length !== 1 || matches[0]?.content !== row.content) {
    return undefined;
  }
  return {
    chunkId: owner.id,
    side: DiffSides.NEW,
    startLine: row.line,
    endLine: row.line,
  };
}

interface EvidenceSnippet {
  path: string;
  startLine: number;
  side: EvidenceLine["side"];
  lines: string[];
  jumps: { target: LineLinkTarget; returnKey: string; location: string }[];
}

export function buildEvidenceSnippets(
  rows: readonly EvidenceLine[],
  chunks: readonly BriefChunk[] | undefined,
  full: FileRowsCache | undefined,
  evidence: string,
): EvidenceSnippet[] {
  const groups = new Map<string, EvidenceLine[]>();
  for (const row of rows) {
    const key = `${row.side}:${row.file}`;
    const group = groups.get(key) ?? [];
    const cited = group.some((held) => held.line === row.line);
    if (!cited) {
      group.push(row);
    }
    groups.set(key, group);
  }
  const snippets: EvidenceSnippet[] = [];
  for (const group of groups.values()) {
    group.sort((left, right) => left.line - right.line);
    let snippet: EvidenceSnippet | undefined;
    for (const row of group) {
      const { startLine, lines } = row.excerpt;
      const path = formatDisplayPath(row.file);
      const end = snippet ? snippet.startLine + snippet.lines.length : 0;
      if (!snippet || startLine > end) {
        snippet = { path, startLine, side: row.side, lines: [], jumps: [] };
        snippets.push(snippet);
      }
      const overlap = snippet.startLine + snippet.lines.length - startLine;
      const tail = lines
        .slice(overlap)
        .map((line) => formatDisplayDiffLine(line));
      snippet.lines.push(...tail);
      const target = chunks && findReviewTarget(row, chunks, full);
      if (target) {
        const returnKey = JSON.stringify([
          evidence,
          row.file,
          row.side,
          row.line,
        ]);
        snippet.jumps.push({
          target,
          returnKey,
          location: `${path}:${row.line}`,
        });
      }
    }
  }
  return snippets;
}
