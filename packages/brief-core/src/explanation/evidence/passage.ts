import { readSource, classifyPassage } from "./source";
import { DiffSides, type ExplanationPassage } from "types";
import type { PassageRequest } from "../answer";
import type { EvidenceContext, EvidenceRow } from "./types";

const MAX_ROWS = 20;
/** The most rows a reply may cite in one range, counting both sides of a change. */
export const MAX_CITED_ROWS = 60;

interface SideRow {
  readonly id: number;
  readonly line: number;
  readonly content: string;
}

/**
 * The rows a range names on its own side, in order. Rows that exist only on the
 * other side are skipped, because a change interleaves the two. A row outside
 * the hunk or already cited refuses the whole range.
 */
function readSideRows(
  { rows, used }: EvidenceContext,
  { side, startId, endId }: PassageRequest,
): readonly SideRow[] {
  const start: EvidenceRow | undefined = rows.get(startId);
  if (!start || endId - startId >= MAX_CITED_ROWS) {
    return [];
  }
  const found: SideRow[] = [];
  for (let id = startId; id <= endId; id++) {
    const row = rows.get(id);
    if (row?.hunk !== start.hunk) {
      return [];
    }
    const line = side === DiffSides.OLD ? row.oldLine : row.newLine;
    if (line) {
      found.push({ id, line, content: row.content });
    } else if (!row.oldLine && !row.newLine) {
      return [];
    }
  }
  return found.some((row) => used.has(row.id)) ? [] : found.slice(0, MAX_ROWS);
}

/** Reads a cited range from the pinned file, up to the rows a reader is shown. */
export function resolvePassage(
  context: EvidenceContext,
  request: PassageRequest,
): ExplanationPassage | undefined {
  const { input, rows, used } = context;
  const cited = readSideRows(context, request);
  const first = cited[0];
  const last = cited.at(-1);
  const start = first && rows.get(first.id);
  if (!first || !last || !start) {
    return undefined;
  }

  const old = request.side === DiffSides.OLD;
  const path = old ? start.paths.pre : start.paths.post;
  const ref = old ? input.base : input.head;
  const candidates = input.files.filter(
    (source) => source.path === path && source.ref === ref,
  );
  const file = candidates.length === 1 ? candidates[0] : undefined;
  if (!file) {
    return undefined;
  }
  const source = readSource(context, file);
  const exact = cited.every(
    ({ line, content }, index) =>
      line === first.line + index && source.lines[line - 1] === content,
  );
  if (!exact || !cited.some(({ content }) => content.trim())) {
    return undefined;
  }

  for (const { id } of cited) {
    used.add(id);
  }
  return {
    ...request,
    startId: first.id,
    endId: last.id,
    kind: classifyPassage(path, source, first.line, last.line),
    ref,
    path,
    hunk: start.hunk,
    startLine: first.line,
    endLine: last.line,
    lines: cited.map(({ content }) => content),
  };
}
