import { DiffSides } from "types/comments";
import {
  ExplanationChangeTypes,
  ExplanationVisualChanges,
  ExplanationVisualKinds,
  type ComparisonEntry,
  type FlowNode,
  type FlowPath,
  type FlowStep,
  type VisualStep,
} from "types/explanation";
import type { Mutable } from "types/utils";
import { z } from "zod/v4";
import { EXPLANATION_LIMITS } from "./consts";
import { buildTextSchema } from "./text";
import type {
  ParsedCheck,
  ParsedExplanationAnswer,
  ParsedExplanationOpening,
  ParsedOutcome,
  ParsedPictures,
  ParsedSmallerChange,
  PassageRequest,
} from "./types";

const label = buildTextSchema(EXPLANATION_LIMITS.LABEL);
const detail = buildTextSchema(EXPLANATION_LIMITS.DETAIL);
const optionalDetail = detail.optional().catch(undefined);
const sentence = buildTextSchema(EXPLANATION_LIMITS.SENTENCE)
  .optional()
  .catch(undefined);
const caption = buildTextSchema(EXPLANATION_LIMITS.CAPTION);
const change = z.enum(ExplanationVisualChanges).optional().catch(undefined);

/** The items that parse, up to `max` of them. A list that is no list is empty. */
export function buildListSchema<Item extends z.ZodType>(
  item: Item,
  max: number,
) {
  return z
    .array(item.optional().catch(undefined))
    .catch([])
    .transform((items) =>
      items.filter((kept) => kept !== undefined).slice(0, max),
    );
}

const entry = z
  .object({
    text: detail,
    change,
  })
  .transform(
    ({ text, change: mark }): ComparisonEntry =>
      mark ? { text, change: mark } : { text },
  );
const side = z.array(entry).min(1).max(EXPLANATION_LIMITS.ROWS);

const visualCase = z.object({ label, before: detail, after: detail });
const result = z.object({ label, result: detail });

const step = z
  .object({ label, detail: optionalDetail })
  .transform(
    (value): VisualStep =>
      value.detail
        ? { label: value.label, detail: value.detail }
        : { label: value.label },
  );

/** Rows, outcomes, pictures and points are all numbered from one. */
const rowId = z.coerce.number().pipe(z.int().positive());

export const pointId = z.preprocess((value) => {
  const decimal = typeof value === "string" && /^[1-9]\d*$/u.test(value);
  const valid = typeof value === "number" || decimal;
  return valid ? value : undefined;
}, rowId);

const visual = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal(ExplanationVisualKinds.COMPARISON),
    caption,
    before: side,
    after: side,
  }),
  z.object({
    kind: z.literal(ExplanationVisualKinds.CASES),
    caption,
    rows: z.array(visualCase).min(2).max(EXPLANATION_LIMITS.ROWS),
  }),
  z
    .object({
      kind: z.literal(ExplanationVisualKinds.PICTURES),
      caption,
      before: rowId.optional().catch(undefined),
      after: rowId,
    })
    .transform(
      ({ before, ...rest }): ParsedPictures =>
        before ? { ...rest, before } : rest,
    ),
  z.object({
    kind: z.literal(ExplanationVisualKinds.RESULTS),
    caption,
    rows: z.array(result).min(2).max(EXPLANATION_LIMITS.ROWS),
  }),
  z.object({
    kind: z.literal(ExplanationVisualKinds.STEPS),
    caption,
    steps: z.array(step).min(2).max(EXPLANATION_LIMITS.STEPS),
  }),
  z
    .object({
      kind: z.literal(ExplanationVisualKinds.TABLE),
      caption,
      columns: z.array(label).min(2).max(EXPLANATION_LIMITS.COLUMNS),
      rows: z.array(z.array(detail)).min(1).max(EXPLANATION_LIMITS.TABLE_ROWS),
    })
    .refine(({ columns, rows }) =>
      rows.every((row) => row.length === columns.length),
    ),
]);

const nodeShape = { label, detail: optionalDetail, change };

function keepNode(value: {
  label: string;
  detail?: string | undefined;
  change?: FlowNode["change"] | undefined;
}): Mutable<FlowNode> {
  const kept: Mutable<FlowNode> = { label: value.label };
  if (value.detail) {
    kept.detail = value.detail;
  }
  if (value.change) {
    kept.change = value.change;
  }
  return kept;
}

const branch = z.object({
  when: label,
  steps: z
    .array(z.object(nodeShape).transform(keepNode))
    .min(1)
    .max(EXPLANATION_LIMITS.BRANCH_STEPS),
});
const flowStep = z
  .object({ ...nodeShape, branch: branch.optional() })
  .transform(({ branch: detour, ...node }): FlowStep => {
    const kept = keepNode(node);
    return detour ? { ...kept, branch: detour } : kept;
  });
const flowPath = z
  .object({
    name: label.optional().catch(undefined),
    steps: z.array(flowStep).min(2).max(EXPLANATION_LIMITS.STEPS),
  })
  .transform(
    ({ name, steps }): FlowPath => (name ? { name, steps } : { steps }),
  );
// A step or branch left out would draw a system that does not exist, so one bad
// part costs the whole flow.
const flow = z.object({
  caption,
  paths: z.array(flowPath).min(1).max(EXPLANATION_LIMITS.PATHS),
});

const passage = z
  .object({
    side: z.enum(DiffSides),
    start: rowId,
    end: rowId,
    label: buildTextSchema(EXPLANATION_LIMITS.PASSAGE_LABEL)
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

const smallerChange = z
  .object({
    entry: pointId.optional().catch(undefined),
    title: buildTextSchema(EXPLANATION_LIMITS.TITLE),
    text: buildTextSchema(EXPLANATION_LIMITS.SENTENCE),
    passage,
  })
  .transform(
    ({ title, text, passage: request, entry: number }): ParsedSmallerChange => {
      const parsed: Mutable<ParsedSmallerChange> = {
        title,
        text,
        passage: request,
      };
      if (number) {
        parsed.entry = number;
      }
      return parsed;
    },
  );

const term = z.object({
  term: buildTextSchema(EXPLANATION_LIMITS.TERM),
  meaning: buildTextSchema(EXPLANATION_LIMITS.SENTENCE),
});

const check = z
  .object({
    text: buildTextSchema(EXPLANATION_LIMITS.SENTENCE),
    outcome: rowId.optional().catch(undefined),
  })
  .optional()
  .catch(undefined);

function keepCheck(
  wanted: NonNullable<z.infer<typeof check>>,
  replied: readonly (ParsedOutcome | undefined)[],
): ParsedCheck {
  const target = wanted.outcome && replied[wanted.outcome - 1];
  const kept: Mutable<ParsedCheck> = { text: wanted.text };
  if (target) {
    kept.outcome = target;
  }
  return kept;
}

/** What every reply opens with. A part that can be left out catches on its own, so one bad part never costs the rest. */
export const openingShape = {
  headline: buildTextSchema(EXPLANATION_LIMITS.HEADLINE).catch(""),
  type: z.enum(ExplanationChangeTypes).optional().catch(undefined),
  area: sentence,
  why: sentence,
  terms: buildListSchema(term, EXPLANATION_LIMITS.TERMS),
};

type ReplyOpening = z.infer<z.ZodObject<typeof openingShape>>;

export function keepOpening({
  headline,
  type,
  area,
  why,
  terms,
}: ReplyOpening): Mutable<ParsedExplanationOpening> {
  const kept: Mutable<ParsedExplanationOpening> = { headline };
  if (type) {
    kept.type = type;
  }
  if (area) {
    kept.area = area;
  }
  if (why) {
    kept.why = why;
  }
  if (terms.length) {
    kept.terms = terms;
  }
  return kept;
}

function buildReplySchema(reference: z.ZodType<number>) {
  const outcome = z
    .object({
      entry: reference.optional().catch(undefined),
      title: buildTextSchema(EXPLANATION_LIMITS.TITLE),
      explanation: buildTextSchema(EXPLANATION_LIMITS.BODY),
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
        related: rest.related.slice(0, EXPLANATION_LIMITS.RELATED_PASSAGES),
      };
      if (rest.entry) {
        parsed.entry = rest.entry;
      }
      if (rest.how) {
        parsed.how = rest.how;
      }
      if (rest.visual) {
        parsed.visual = rest.visual;
      }
      return parsed;
    });

  return z
    .object({
      ...openingShape,
      check,
      flow: flow.optional().catch(undefined),
      // The check counts every outcome of the reply, so the bad ones leave after it.
      outcomes: z.array(outcome.optional().catch(undefined)).catch([]),
      smaller: buildListSchema(
        smallerChange,
        EXPLANATION_LIMITS.SMALLER_CHANGES,
      ),
    })
    .transform((reply): ParsedExplanationAnswer => {
      const parsed: Mutable<ParsedExplanationAnswer> = {
        ...keepOpening(reply),
        outcomes: reply.outcomes
          .filter((item) => item !== undefined)
          .slice(0, EXPLANATION_LIMITS.OUTCOMES),
        smaller: reply.smaller,
      };
      if (reply.check) {
        parsed.check = keepCheck(reply.check, reply.outcomes);
      }
      if (reply.flow) {
        parsed.flow = reply.flow;
      }
      return parsed;
    });
}

/** The title retry predates multipart answers. Narrowing its accepted entries can spend another run. */
export const ReplySchema = buildReplySchema(rowId);
export const CoverageReplySchema = buildReplySchema(pointId);
