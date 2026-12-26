import { readSource, classifyPassage } from "./source";
import { DiffSides, type CombinedPassage } from "types";
import type { PassageRequest } from "../answer";
import type { EvidenceContext, SourceAnalysis } from "./types";

const MAX_ROWS = 12;
const SPLIT_ROWS = MAX_ROWS + 1;

function matchSource(context: EvidenceContext, request: PassageRequest) {
  const { input, rows, used } = context;
  const { side, startId, endId } = request;
  const start = rows.get(startId);
  if (!start) {
    return undefined;
  }
  const old = side === DiffSides.OLD;
  const path = old ? start.paths.pre : start.paths.post;
  const ref = old ? input.base : input.head;
  const startLine = old ? start.oldLine : start.newLine;
  const candidates = input.files.filter(
    (source) => source.path === path && source.ref === ref,
  );
  const file = candidates.length === 1 ? candidates[0] : undefined;
  if (!startLine || !file) {
    return undefined;
  }

  const source = readSource(context, file);
  if (!source) {
    return undefined;
  }
  const lines: string[] = [];
  for (let id = startId; id <= endId; id++) {
    const row = rows.get(id);
    const valid = row?.hunk === start.hunk && !used.has(id);
    if (!valid) {
      return undefined;
    }
    const line = old ? row.oldLine : row.newLine;
    const matches =
      line === startLine + lines.length &&
      source.lines[line - 1] === row.content;
    if (!matches) {
      return undefined;
    }
    lines.push(row.content);
  }
  if (!lines.some((line) => line.trim())) {
    return undefined;
  }

  const endLine = startLine + lines.length - 1;
  const kind = classifyPassage(path, source, startLine, endLine);
  const passage = {
    ...request,
    kind,
    ref,
    path,
    hunk: start.hunk,
    startLine,
    endLine,
    lines,
  };
  return { passage, source };
}

// Only called for thirteen rows, so every internal cut leaves 1-12 rows per part.
function findStatementCut(source: SourceAnalysis, passage: CombinedPassage) {
  let cut: number | undefined;
  for (const list of source.statements ?? []) {
    const first = list.findIndex(
      (statement) => statement.start === passage.startLine,
    );
    const last = list.findIndex(
      (statement) => statement.end === passage.endLine,
    );
    if (first < 0 || last <= first) {
      continue;
    }
    for (let index = first; index < last; index++) {
      const end = list[index]?.end;
      const next = list[index + 1]?.start;
      const separate = end !== undefined && next !== undefined && end < next;
      if (separate) {
        cut = passage.startId + (end - passage.startLine);
      }
    }
  }
  return cut;
}

function splitPassage(
  context: EvidenceContext,
  source: SourceAnalysis,
  passage: CombinedPassage,
) {
  const cut = findStatementCut(source, passage);
  if (cut === undefined) {
    return undefined;
  }
  const { startId, endId, side, label } = passage;
  const leading = { startId, endId: cut, side };
  const first = matchSource(
    context,
    label ? { ...leading, label } : leading,
  )?.passage;
  const next = matchSource(context, {
    startId: cut + 1,
    endId,
    side,
  })?.passage;
  if (!first || !next) {
    return undefined;
  }
  const recovered = [...first.lines, ...next.lines].join("\n");
  const exact =
    first.lines.length <= MAX_ROWS &&
    next.lines.length <= MAX_ROWS &&
    recovered === passage.lines.join("\n");
  return exact ? [first, next] : undefined;
}

export function resolvePassage(
  context: EvidenceContext,
  request: PassageRequest,
): CombinedPassage[] | undefined {
  const length = request.endId - request.startId + 1;
  if (length > SPLIT_ROWS) {
    return undefined;
  }
  const match = matchSource(context, request);
  if (!match) {
    return undefined;
  }
  const { passage, source } = match;
  const parts =
    length === SPLIT_ROWS ? splitPassage(context, source, passage) : [passage];
  if (!parts) {
    return undefined;
  }

  for (let id = request.startId; id <= request.endId; id++) {
    context.used.add(id);
  }
  return parts;
}
