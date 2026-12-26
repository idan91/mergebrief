import { DiffSides } from "types/comments";
import {
  CombinedVisualChanges,
  CombinedVisualKinds,
  CombinedVisualTones,
  type ComparisonEntry,
  type VisualState,
  type VisualStep,
} from "types/combined";
import type { Mutable } from "types/utils";
import { z } from "zod/v4";
import { COMBINED_LIMITS } from "./consts";
import { buildTextSchema } from "./text";
import type {
  ParsedCombinedAnswer,
  ParsedOutcome,
  PassageRequest,
} from "./types";

const label = buildTextSchema(COMBINED_LIMITS.LABEL);
const detail = buildTextSchema(COMBINED_LIMITS.DETAIL);
const optionalDetail = detail.optional().catch(undefined);
const sentence = buildTextSchema(COMBINED_LIMITS.SENTENCE)
  .optional()
  .catch(undefined);
const caption = buildTextSchema(COMBINED_LIMITS.CAPTION);

const entry = z
  .object({
    text: detail,
    change: z.enum(CombinedVisualChanges).optional().catch(undefined),
  })
  .transform(
    ({ text, change }): ComparisonEntry =>
      change ? { text, change } : { text },
  );
const side = z.array(entry).min(1).max(COMBINED_LIMITS.ROWS);

const result = z.object({
  label,
  result: detail,
  tone: z.enum(CombinedVisualTones).catch(CombinedVisualTones.NEUTRAL),
});

const state = z
  .object({
    label,
    rows: z.array(result).min(1).max(COMBINED_LIMITS.ROWS),
    note: optionalDetail,
  })
  .transform(
    ({ note, ...rest }): VisualState => (note ? { ...rest, note } : rest),
  );

const step = z
  .object({
    label,
    detail: optionalDetail,
    tone: z.enum(CombinedVisualTones).optional().catch(undefined),
  })
  .transform((value): VisualStep => {
    const kept: Mutable<VisualStep> = { label: value.label };
    if (value.detail) {
      kept.detail = value.detail;
    }
    if (value.tone) {
      kept.tone = value.tone;
    }
    return kept;
  });

const visual = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal(CombinedVisualKinds.COMPARISON),
    caption,
    before: side,
    after: side,
  }),
  z.object({
    kind: z.literal(CombinedVisualKinds.RESULTS),
    caption,
    rows: z.array(result).min(2).max(COMBINED_LIMITS.ROWS),
  }),
  z.object({
    kind: z.literal(CombinedVisualKinds.STATES),
    caption,
    states: z.array(state).min(2).max(COMBINED_LIMITS.STATES),
  }),
  z.object({
    kind: z.literal(CombinedVisualKinds.STEPS),
    caption,
    steps: z.array(step).min(2).max(COMBINED_LIMITS.STEPS),
  }),
  z
    .object({
      kind: z.literal(CombinedVisualKinds.TABLE),
      caption,
      columns: z.array(label).min(2).max(COMBINED_LIMITS.COLUMNS),
      rows: z.array(z.array(detail)).min(1).max(COMBINED_LIMITS.TABLE_ROWS),
    })
    .refine(({ columns, rows }) =>
      rows.every((row) => row.length === columns.length),
    ),
]);

const rowId = z.coerce.number().pipe(z.int().positive());
const passage = z
  .object({
    side: z.enum(DiffSides),
    start: rowId,
    end: rowId,
    label: buildTextSchema(COMBINED_LIMITS.PASSAGE_LABEL)
      .optional()
      .catch(undefined),
  })
  .transform((value): PassageRequest => {
    const { side: diffSide, start, end } = value;
    const request: Mutable<PassageRequest> = {
      side: diffSide,
      startId: start,
      endId: end,
    };
    if (value.label) {
      request.label = value.label;
    }
    return request;
  })
  .optional()
  .catch(undefined);

const outcome = z
  .object({
    title: buildTextSchema(COMBINED_LIMITS.TITLE),
    explanation: buildTextSchema(COMBINED_LIMITS.EXPLANATION),
    how: sentence,
    visual: visual.optional().catch(undefined),
    first: passage,
    related: z.array(passage).catch([]),
  })
  .transform(({ title, explanation, ...rest }): ParsedOutcome => {
    const parsed: Mutable<ParsedOutcome> = {
      title,
      explanation,
      first: rest.first,
      related: rest.related.slice(0, COMBINED_LIMITS.RELATED),
    };
    if (rest.how) {
      parsed.how = rest.how;
    }
    if (rest.visual) {
      parsed.visual = rest.visual;
    }
    return parsed;
  });

/** Every part that can be left out catches on its own, so one bad part never costs the rest. */
export const ReplySchema = z
  .object({
    headline: buildTextSchema(COMBINED_LIMITS.HEADLINE).catch(""),
    area: sentence,
    why: sentence,
    outcomes: z
      .array(outcome.optional().catch(undefined))
      .catch([])
      .transform((items) =>
        items
          .filter((item) => item !== undefined)
          .slice(0, COMBINED_LIMITS.OUTCOMES),
      ),
  })
  .transform(({ headline, area, why, outcomes }): ParsedCombinedAnswer => {
    const parsed: Mutable<ParsedCombinedAnswer> = { headline, outcomes };
    if (area) {
      parsed.area = area;
    }
    if (why) {
      parsed.why = why;
    }
    return parsed;
  });
