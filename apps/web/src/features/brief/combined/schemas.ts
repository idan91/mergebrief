import {
  ALLOWED_ID_PATTERN,
  CombinedViewStates,
  type CombinedResult,
} from "contract";
import { DiffSides } from "types/comments";
import {
  CombinedAttemptStates,
  CombinedRequestDispositions,
  CombinedVisualChanges,
  CombinedVisualKinds,
  CombinedVisualTones,
  PassageKinds,
} from "types/combined";
import { z } from "zod/v4";
import { dropInvalidKeys } from "@web/utils/drop-keys";
import { buildOpenEnumSchema } from "@web/utils/open-enum";
import type { CombinedScope } from "./types";

const MAX_OUTCOMES = 8;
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
        change: z.enum(CombinedVisualChanges).exactOptional(),
      }),
      ["change"],
    ).readonly(),
  )
  .min(1)
  .readonly();
const tone = z.enum(CombinedVisualTones);
const rows = z
  .array(
    z
      .object({
        label: reference,
        result: reference,
        tone: tone.catch(CombinedVisualTones.NEUTRAL),
      })
      .readonly(),
  )
  .min(1)
  .readonly();
const states = z
  .array(
    z
      .object({ label: reference, rows, note: reference.exactOptional() })
      .readonly(),
  )
  .min(1)
  .readonly();
const steps = z
  .array(
    dropInvalidKeys(
      z.object({
        label: reference,
        detail: reference.exactOptional(),
        tone: tone.exactOptional(),
      }),
      ["tone"],
    ).readonly(),
  )
  .min(1)
  .readonly();
const cells = z.array(z.string()).min(1).readonly();

const caption = reference;
const visual = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal(CombinedVisualKinds.COMPARISON),
      caption,
      before: entries,
      after: entries,
    })
    .readonly(),
  z
    .object({ kind: z.literal(CombinedVisualKinds.RESULTS), caption, rows })
    .readonly(),
  z
    .object({ kind: z.literal(CombinedVisualKinds.STATES), caption, states })
    .readonly(),
  z
    .object({ kind: z.literal(CombinedVisualKinds.STEPS), caption, steps })
    .readonly(),
  z
    .object({
      kind: z.literal(CombinedVisualKinds.TABLE),
      caption,
      columns: cells,
      rows: z.array(cells).min(1).readonly(),
    })
    .readonly(),
]);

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
  }),
  ["visual", "how"],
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

function matchesEvidence(result: CombinedResult) {
  const ids = new Set<string>();
  for (const item of result.answer.outcomes) {
    if (ids.has(item.id)) {
      return false;
    }
    ids.add(item.id);
    for (const excerpt of [item.first, ...item.related]) {
      const sha =
        excerpt.side === DiffSides.OLD ? result.mergeBaseSha : result.headSha;
      if (excerpt.ref !== sha) {
        return false;
      }
    }
  }
  return true;
}

const resultSchema = summary
  .extend({
    answer: dropInvalidKeys(
      z.object({
        headline: reference,
        summary: z.string(),
        area: reference.exactOptional(),
        why: reference.exactOptional(),
        outcomes: z.array(outcome).min(1).max(MAX_OUTCOMES).readonly(),
        omitted: z.int().positive().exactOptional(),
      }),
      ["area", "why"],
    ).readonly(),
  })
  .refine(matchesEvidence)
  .readonly();

export const attemptSchema = z
  .object({
    id: rowId,
    state: buildOpenEnumSchema(CombinedAttemptStates),
    disposition: buildOpenEnumSchema(
      CombinedRequestDispositions,
    ).exactOptional(),
    startedAt: timestamp,
    elapsedMs: z.int().nonnegative().exactOptional(),
    reason: z.string().exactOptional(),
  })
  .readonly();

export function buildCombinedSchema(scope: CombinedScope) {
  return z
    .object({
      state: buildOpenEnumSchema(CombinedViewStates),
      enabled: z.boolean(),
      canRequest: z.boolean(),
      awaitsAutomatic: z.boolean().exactOptional(),
      result: resultSchema.exactOptional(),
      attempt: attemptSchema.exactOptional(),
      limitation: z.string().exactOptional(),
    })
    .refine(({ state, result }) => {
      if (state !== CombinedViewStates.CURRENT) {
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

export function buildHistorySchema(scope: CombinedScope) {
  const item = summary
    .refine(
      (value) => value.baseSha === scope.base && value.headSha === scope.head,
    )
    .readonly();
  return z.object({ results: z.array(item).readonly() }).readonly();
}

export function buildEvidenceSchema(scope: CombinedScope, id: string) {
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
