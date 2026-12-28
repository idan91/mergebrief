import {
  ALLOWED_ID_PATTERN,
  ExplanationViewStates,
  type ExplanationResult,
} from "contract";
import { DiffSides } from "types/comments";
import {
  ExplanationAttemptStates,
  ExplanationChangeTypes,
  ExplanationRequestDispositions,
  ExplanationVisualChanges,
  ExplanationVisualKinds,
  PassageKinds,
} from "types/explanation";
import { z } from "zod/v4";
import { dropInvalidKeys } from "@web/utils/drop-keys";
import { buildOpenEnumSchema } from "@web/utils/open-enum";
import type { ExplanationScope } from "./types";

const MAX_PASSAGE_ROWS = 20;
const reference = z.string().regex(/\S/);
const rowId = z.string().regex(ALLOWED_ID_PATTERN);
const timestamp = z.iso.datetime({ offset: true });
const line = z.int().positive();
const passage = z
  .object({
    kind: buildOpenEnumSchema(PassageKinds).pipe(z.enum(PassageKinds)),
    side: buildOpenEnumSchema(DiffSides).pipe(z.enum(DiffSides)),
    path: reference,
    ref: reference,
    hunk: z.int().nonnegative(),
    startId: line,
    endId: line,
    startLine: line,
    endLine: line,
    lines: z.array(z.string()).min(1).max(MAX_PASSAGE_ROWS).readonly(),
    label: reference.exactOptional(),
  })
  .refine((value) => {
    const length = value.lines.length;
    const complete =
      value.endLine - value.startLine + 1 === length &&
      value.endId - value.startId + 1 >= length;
    return complete;
  })
  .readonly();

const entries = z
  .array(
    dropInvalidKeys(
      z.object({
        text: reference,
        change: z.enum(ExplanationVisualChanges).exactOptional(),
      }),
      ["change"],
    ).readonly(),
  )
  .min(1)
  .readonly();
const cases = z
  .array(
    z
      .object({ label: reference, before: reference, after: reference })
      .readonly(),
  )
  .min(1)
  .readonly();
const rows = z
  .array(z.object({ label: reference, result: reference }).readonly())
  .min(1)
  .readonly();
const steps = z
  .array(
    z
      .object({ label: reference, detail: reference.exactOptional() })
      .readonly(),
  )
  .min(1)
  .readonly();
const cells = z.array(z.string()).min(1).readonly();

const caption = reference;
const visual = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal(ExplanationVisualKinds.COMPARISON),
      caption,
      before: entries,
      after: entries,
    })
    .readonly(),
  z
    .object({
      kind: z.literal(ExplanationVisualKinds.CASES),
      caption,
      rows: cases,
    })
    .readonly(),
  z
    .object({
      kind: z.literal(ExplanationVisualKinds.PICTURES),
      caption,
      before: reference.exactOptional(),
      after: reference,
    })
    .readonly(),
  z
    .object({ kind: z.literal(ExplanationVisualKinds.RESULTS), caption, rows })
    .readonly(),
  z
    .object({ kind: z.literal(ExplanationVisualKinds.STEPS), caption, steps })
    .readonly(),
  z
    .object({
      kind: z.literal(ExplanationVisualKinds.TABLE),
      caption,
      columns: cells,
      rows: z.array(cells).min(1).readonly(),
    })
    .readonly(),
]);

const nodeShape = {
  label: reference,
  detail: reference.exactOptional(),
  change: z.enum(ExplanationVisualChanges).exactOptional(),
};
const branch = z
  .object({
    when: reference,
    steps: z
      .array(dropInvalidKeys(z.object(nodeShape), ["change"]).readonly())
      .min(1)
      .readonly(),
  })
  .readonly();
const flowStep = dropInvalidKeys(
  z.object({ ...nodeShape, branch: branch.exactOptional() }),
  ["change"],
).readonly();
const flowPath = z
  .object({
    name: reference.exactOptional(),
    steps: z.array(flowStep).min(1).readonly(),
  })
  .readonly();
const flow = z
  .object({ caption, paths: z.array(flowPath).min(1).readonly() })
  .readonly();

// A newer server may send a kind of visual this page cannot draw. The words still read.
const outcome = dropInvalidKeys(
  z.object({
    id: reference,
    title: reference,
    explanation: reference,
    how: reference.exactOptional(),
    visual: visual.exactOptional(),
    first: passage,
    related: z.array(passage).readonly(),
    gaps: z.array(z.string()).readonly(),
    section: line.exactOptional(),
  }),
  ["visual", "how", "section"],
).readonly();

const source = z
  .object({
    kind: reference,
    reference,
    version: reference,
    observedAt: timestamp,
    limitation: z.string().exactOptional(),
  })
  .readonly();

const summary = z.object({
  id: rowId,
  current: z.boolean(),
  baseSha: reference,
  headSha: reference,
  mergeBaseSha: reference,
  headIndex: z.int().positive(),
  generatedAt: timestamp,
  briefDigest: reference,
  packetDigest: reference,
  configurationDigest: reference,
  promptDigest: reference,
  filterDigest: reference,
  provider: reference,
  model: reference,
  effort: reference,
  sources: z.array(source).min(1).readonly(),
});

function matchesEvidence(result: ExplanationResult) {
  const { outcomes, smaller = [] } = result.answer;
  const ids = new Set(outcomes.map(({ id }) => id));
  if (ids.size !== outcomes.length) {
    return false;
  }
  const passages = [
    ...outcomes.flatMap(({ first, related }) => [first, ...related]),
    ...smaller.map((item) => item.passage),
  ];
  return passages.every(({ side, ref }) => {
    const sha = side === DiffSides.OLD ? result.mergeBaseSha : result.headSha;
    return ref === sha;
  });
}

const check = dropInvalidKeys(
  z.object({ text: reference, outcomeId: reference.exactOptional() }),
  ["outcomeId"],
).readonly();
const terms = z
  .array(z.object({ term: reference, meaning: reference }).readonly())
  .readonly();
const smaller = z
  .array(
    dropInvalidKeys(
      z.object({
        title: reference,
        text: reference,
        passage,
        section: line.exactOptional(),
      }),
      ["section"],
    ).readonly(),
  )
  .readonly();
const sections = z
  .array(z.object({ title: reference, text: reference }).readonly())
  .min(1)
  .readonly();

const resultSchema = summary
  .extend({
    answer: dropInvalidKeys(
      z.object({
        headline: reference,
        summary: z.string(),
        type: z.enum(ExplanationChangeTypes).exactOptional(),
        area: reference.exactOptional(),
        why: reference.exactOptional(),
        check: check.exactOptional(),
        terms: terms.exactOptional(),
        flow: flow.exactOptional(),
        smaller: smaller.exactOptional(),
        sections: sections.exactOptional(),
        unexplained: z.array(reference).min(1).readonly().exactOptional(),
        outcomes: z.array(outcome).min(1).readonly(),
        omitted: z.int().positive().exactOptional(),
        shortened: z.array(z.string().min(1)).min(1).readonly().exactOptional(),
      }),
      [
        "type",
        "area",
        "why",
        "check",
        "terms",
        "flow",
        "smaller",
        "sections",
        "unexplained",
        "shortened",
      ],
    ).readonly(),
  })
  .refine(matchesEvidence)
  .readonly();

export const attemptSchema = z
  .object({
    id: rowId,
    state: buildOpenEnumSchema(ExplanationAttemptStates),
    disposition: buildOpenEnumSchema(
      ExplanationRequestDispositions,
    ).exactOptional(),
    startedAt: timestamp,
    elapsedMs: z.int().nonnegative().exactOptional(),
    reason: z.string().exactOptional(),
  })
  .readonly();

export function buildExplanationSchema(scope: ExplanationScope) {
  const outdatedResult = resultSchema.refine(
    (value) => value.baseSha === scope.base && value.headSha === scope.head,
  );
  const view = z.object({
    state: buildOpenEnumSchema(ExplanationViewStates),
    enabled: z.boolean(),
    canRequest: z.boolean(),
    offForInstance: z.boolean().exactOptional(),
    awaitsAutomatic: z.boolean().exactOptional(),
    result: resultSchema.exactOptional(),
    outdatedResult: outdatedResult.exactOptional(),
    attempt: attemptSchema.exactOptional(),
    limitation: z.string().exactOptional(),
  });
  return dropInvalidKeys(view, ["outdatedResult"])
    .refine(({ state, result }) => {
      if (state !== ExplanationViewStates.CURRENT) {
        return result === undefined;
      }
      const matches =
        result?.current &&
        result.baseSha === scope.base &&
        result.headSha === scope.head;
      return matches;
    })
    .readonly();
}

export const estimateSchema = z
  .discriminatedUnion("available", [
    z.object({ available: z.literal(false), reason: reference }),
    z.object({
      available: z.literal(true),
      route: z
        .object({ provider: reference, model: reference, effort: reference })
        .readonly()
        .exactOptional(),
      quoteId: z.string().regex(/^[0-9a-f]{64}$/),
      expiresAt: timestamp,
      inputTokens: line,
      maxOutputTokens: line,
    }),
  ])
  .readonly();

export function buildHistorySchema(scope: ExplanationScope) {
  const item = summary
    .refine(
      (value) => value.baseSha === scope.base && value.headSha === scope.head,
    )
    .readonly();
  return z.object({ results: z.array(item).readonly() }).readonly();
}

export function buildEvidenceSchema(scope: ExplanationScope, id: string) {
  return z
    .object({ resultId: rowId })
    .passthrough()
    .refine((value) => value.resultId === id)
    .transform(({ resultId, ...rest }) => ({ ...rest, id: resultId }))
    .pipe(resultSchema)
    .refine(
      (value) => value.baseSha === scope.base && value.headSha === scope.head,
    );
}
