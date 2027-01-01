import type { ExplanationResult } from "contract";
import {
  type HighlightProposal,
  type RevisionEffect,
  type RevisionHighlights,
  MAX_HIGHLIGHTS,
  RevisionHighlightsSchema,
} from "./types";
import { splitInlineCode } from "./inline-code";
import { digestText } from "./digest-text";

export type HighlightTarget = Omit<HighlightProposal, "effect">;
interface HighlightDisplayField extends Pick<
  HighlightTarget,
  "point" | "field"
> {
  text: string;
  visible: boolean;
  group?: string | undefined;
  incomplete?: boolean | undefined;
}

export interface HighlightSnapshot {
  comparison: "previous" | "review";
  baseline: string;
  head: string;
  base: string;
  previousBase: string;
  briefDigest: string;
  resultId: string;
  answerDigest: string;
  authorized: boolean;
  current: boolean;
  fields: readonly HighlightDisplayField[];
}

const MAX_FIELD_BYTES = 8192;
const MAX_FIELDS = 32;

export function renderHighlightFields(
  view: HighlightSnapshot,
): string | undefined {
  if (!canAnnotate(view) || view.fields.length > MAX_FIELDS) {
    return undefined;
  }
  const fields = JSON.stringify(
    view.fields.map(({ point, field, text, group, incomplete }) => ({
      point,
      field,
      text,
      group,
      incomplete,
    })),
  )
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e");
  return new TextEncoder().encode(fields).length <= MAX_FIELD_BYTES
    ? fields
    : undefined;
}

function canAnnotate(view: HighlightSnapshot) {
  return (
    view.current &&
    view.authorized &&
    view.fields.length > 0 &&
    [
      view.resultId,
      view.answerDigest,
      view.briefDigest,
      view.base,
      view.previousBase,
      view.baseline,
      view.head,
    ].every(Boolean)
  );
}

interface HighlightRange {
  start: number;
  end: number;
  visible: boolean;
}

function splitsToken(text: string, offset: number): boolean {
  const left = text.slice(0, offset);
  const right = text.slice(offset);
  const word =
    /[\p{L}\p{M}\p{N}_]$/u.test(left) && /^[\p{L}\p{M}\p{N}_]/u.test(right);
  const compound =
    (/[\p{L}\p{M}\p{N}_][\p{Dash}\p{Cf}’']$/u.test(left) &&
      /^[\p{L}\p{M}\p{N}_]/u.test(right)) ||
    (/[\p{L}\p{M}\p{N}_]$/u.test(left) &&
      /^[\p{Dash}\p{Cf}’'][\p{L}\p{M}\p{N}_]/u.test(right));
  const number =
    (/[+\p{Dash}]$/u.test(left) && /^[.,]?\d/u.test(right)) ||
    (/(?:[.,]|\d[:/])$/u.test(left) && /^\d/u.test(right)) ||
    (/\d$/u.test(left) && /^[.,:/]\d/u.test(right));
  return word || compound || number;
}

function hasVisibleBoundaries(
  text: string,
  start: number,
  end: number,
): boolean {
  if (!text.includes("`")) {
    const split = splitsToken(text, start) || splitsToken(text, end);
    return !split;
  }
  let visibleStart = start;
  let visibleEnd = end;
  const segments = splitInlineCode(text);
  for (const segment of segments) {
    if (!segment.code) {
      continue;
    }
    const closing = segment.offset + segment.text.length + 1;
    for (const marker of [segment.offset, closing]) {
      if (marker < start) {
        visibleStart--;
      }
      if (marker < end) {
        visibleEnd--;
      }
    }
  }
  const visible = segments.map((segment) => segment.text).join("");
  const selection = visible.slice(visibleStart, visibleEnd);
  const split =
    splitsToken(visible, visibleStart) || splitsToken(visible, visibleEnd);
  const complete = Boolean(selection.trim()) && !split;
  return complete;
}

/** UTF-16 offsets refer only to this exact displayed field, after sanitisation. */
export function locateHighlight(
  view: HighlightSnapshot,
  target: HighlightTarget,
): HighlightRange | undefined {
  const { point, field, quote } = target;
  const matches = view.fields.filter(
    (item) => item.point === point && item.field === field,
  );
  const [match] = matches;
  if (
    !canAnnotate(view) ||
    !match ||
    matches.length !== 1 ||
    !quote.trim() ||
    /[\uD800-\uDFFF]/u.test(quote)
  ) {
    return undefined;
  }
  const start = match.text.indexOf(quote);
  if (start < 0 || start !== match.text.lastIndexOf(quote)) {
    return undefined;
  }
  if (target.scope !== "inline" && quote !== match.text) {
    return undefined;
  }
  if (target.scope === "outcome" && field !== "title") {
    return undefined;
  }
  const end = start + quote.length;
  if (!hasVisibleBoundaries(match.text, start, end)) {
    return undefined;
  }
  const title = field === "title";
  if (
    title &&
    (match.incomplete || target.scope === "inline" || quote !== match.text)
  ) {
    return undefined;
  }
  if (point.startsWith("p") && title && target.scope !== "outcome") {
    return undefined;
  }
  if (!point.startsWith("p") && target.scope === "outcome") {
    return undefined;
  }
  return { start, end, visible: match.visible };
}

export type HighlightResult = Pick<
  ExplanationResult,
  | "current"
  | "id"
  | "headSha"
  | "headIndex"
  | "baseSha"
  | "briefDigest"
  | "answer"
>;
export interface HighlightSource {
  result: HighlightResult;
  previousBase: string;
}
export interface HighlightSpan {
  comparison: HighlightSnapshot["comparison"];
  baseline: string;
  head: string;
  base: string;
  headIndex: number | null | undefined;
}

export interface HighlightSelection extends HighlightSpan {
  previousBase: string;
}

export function buildHighlightSnapshot(
  source: HighlightSource,
  span: HighlightSpan,
  options?: { foldsSmaller: boolean },
): HighlightSnapshot | undefined {
  const { result, previousBase } = source;
  if (
    !result.current ||
    result.headSha !== span.head ||
    result.baseSha !== span.base ||
    result.headIndex !== span.headIndex
  ) {
    return undefined;
  }
  const { answer } = result;
  const fields: HighlightDisplayField[] = [];
  for (const [index, outcome] of answer.outcomes.entries()) {
    const point = "p" + index;
    const group = outcome.section ? "g" + (outcome.section - 1) : undefined;
    const incomplete = outcome.gaps.length > 0 || outcome.visual !== undefined;
    fields.push(
      {
        point,
        field: "title",
        text: outcome.title,
        visible: true,
        group,
        incomplete,
      },
      { point, field: "explanation", text: outcome.explanation, visible: true },
    );
    if (outcome.how) {
      fields.push({ point, field: "how", text: outcome.how, visible: false });
    }
  }
  for (const [index, item] of (answer.smaller ?? []).entries()) {
    const point = "s" + index;
    const group = item.section ? "g" + (item.section - 1) : undefined;
    fields.push(
      { point, field: "title", text: item.title, visible: true, group },
      { point, field: "text", text: item.text, visible: true },
    );
  }
  const partial = Boolean(
    answer.omitted || answer.unexplained?.length || answer.shortened?.length,
  );
  const sections = answer.sections ?? [];
  const grouped = [...answer.outcomes, ...(answer.smaller ?? [])].every(
    ({ section }) => {
      const placed = section !== undefined && section <= sections.length;
      return placed;
    },
  );
  const displayed = grouped ? sections : [];
  for (const [index, section] of displayed.entries()) {
    const point = "g" + index;
    const children = fields.filter((child) => child.group === point);
    if (!children.length) {
      continue;
    }
    const incomplete = partial || children.some((child) => child.incomplete);
    fields.push(
      { point, field: "title", text: section.title, visible: true, incomplete },
      { point, field: "text", text: section.text, visible: true },
    );
  }
  const structure = answer.outcomes.map((item) => [item.id, item.gaps]);
  const text = JSON.stringify([
    fields,
    result.headIndex,
    structure,
    answer.omitted,
    answer.unexplained,
    answer.shortened,
  ]);
  return {
    ...span,
    previousBase,
    fields: options?.foldsSmaller
      ? fields.map((item) =>
          item.point.startsWith("s") && item.field === "text"
            ? { ...item, visible: false }
            : item,
        )
      : fields,
    current: true,
    authorized: true,
    briefDigest: result.briefDigest,
    resultId: result.id,
    answerDigest: digestText(text),
  };
}

type StoredHighlightRange = RevisionHighlights["ranges"][number];
function digestHighlights(
  view: HighlightSnapshot,
  effects: readonly RevisionEffect[],
  ranges: readonly StoredHighlightRange[],
): string {
  const evidence = effects.map((item) => [
    item.text,
    item.support.map((ref) => [ref.chunkId, ref.line, ref.side]),
    item.related?.file,
    item.related?.line,
    item.related?.importLine,
    item.rows?.map((row) => [row.condition, row.before, row.after]),
  ]);
  const locations = ranges.map((item) => [
    item.point,
    item.field,
    item.scope,
    item.start,
    item.end,
    item.effect,
  ]);
  const body = JSON.stringify([
    view.comparison,
    view.baseline,
    view.head,
    view.base,
    view.previousBase,
    view.resultId,
    view.briefDigest,
    view.answerDigest,
    evidence,
    locations,
  ]);
  return digestText(body);
}

export function fitHighlights(
  view: HighlightSnapshot,
  effects: readonly RevisionEffect[],
  proposals: readonly HighlightProposal[],
): RevisionHighlights | undefined {
  if (!renderHighlightFields(view)) {
    return undefined;
  }
  const ranges: StoredHighlightRange[] = [];
  for (const proposal of proposals) {
    const { effect, point, field, scope } = proposal;
    const linked = effects[effect - 1];
    if (!linked?.support.some((ref) => ref.side === "new")) {
      continue;
    }
    const located = locateHighlight(view, proposal);
    if (!located) {
      continue;
    }
    const { start, end } = located;
    const conflict = ranges.some((other) => {
      if (other.point !== point) {
        return view.fields.some(
          (item) =>
            (item.group === point &&
              item.point === other.point &&
              field === "title") ||
            (item.group === other.point &&
              item.point === point &&
              other.field === "title"),
        );
      }
      return (
        other.field === "title" ||
        field === "title" ||
        (other.field === field && other.start < end && start < other.end)
      );
    });
    if (conflict) {
      return undefined;
    }
    if (ranges.length < MAX_HIGHLIGHTS) {
      ranges.push({ effect, point, field, scope, start, end });
    }
  }
  if (!ranges.length) {
    return undefined;
  }
  const digest = digestHighlights(view, effects, ranges);
  const parsed = RevisionHighlightsSchema.safeParse({ ranges, digest });
  return parsed.success ? parsed.data : undefined;
}

export function readHighlights(
  view: HighlightSnapshot,
  effects: readonly RevisionEffect[],
  stored: RevisionHighlights,
): readonly StoredHighlightRange[] {
  if (
    !renderHighlightFields(view) ||
    stored.ranges.length > MAX_HIGHLIGHTS ||
    digestHighlights(view, effects, stored.ranges) !== stored.digest
  ) {
    return [];
  }
  const proposals: HighlightProposal[] = [];
  for (const range of stored.ranges) {
    const field = view.fields.find(
      (item) => item.point === range.point && item.field === range.field,
    );
    if (!field || range.end > field.text.length || range.start >= range.end) {
      return [];
    }
    const quote = field.text.slice(range.start, range.end);
    proposals.push({ ...range, quote });
  }
  const fitted = fitHighlights(view, effects, proposals);
  return fitted?.digest === stored.digest ? fitted.ranges : [];
}
