import {
  CallerGaps,
  ALLOWED_ID_PATTERN,
  CombinedViewStates,
  type CombinedResult,
} from "contract";
import { DiffSides } from "types/comments";
import {
  CombinedAttemptStates,
  CombinedRequestDispositions,
  PassageKinds,
} from "types/combined";
import { z } from "zod/v4";
import { buildOpenEnumSchema } from "@web/utils/open-enum";
import type { CombinedScope } from "./types";

const MAX_OUTCOMES = 8;
const MAX_PASSAGE_ROWS = 12;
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
  })
  .refine((value) => {
    const length = value.lines.length;
    const complete =
      value.endLine - value.startLine + 1 === length &&
      value.endId - value.startId + 1 === length;
    return complete;
  })
  .readonly();

const outcome = z
  .object({
    id: reference,
    title: reference,
    explanation: reference,
    table: z.array(z.array(z.string()).readonly()).readonly().exactOptional(),
    first: passage,
    related: z.array(passage).readonly(),
    gaps: z.array(z.string()).readonly(),
  })
  .readonly();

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
    answer: z
      .object({
        lead: reference,
        outcomes: z.array(outcome).min(1).max(MAX_OUTCOMES).readonly(),
      })
      .readonly(),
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
      reservedMicros: z.int().nonnegative().exactOptional(),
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

export function buildRelatedCodeSchema(
  scope: CombinedScope,
  result: CombinedResult,
) {
  const range = z.object({
    ref: z.literal(scope.head),
    path: reference,
    from: line,
    to: line,
  });
  const value = range.extend({ value: z.int() });
  const caller = z
    .object({
      symbol: reference,
      before: value.extend({ ref: z.literal(result.mergeBaseSha) }),
      after: value,
      use: range,
    })
    .refine(
      ({ before, after, use }) =>
        before.path === after.path &&
        before.value !== after.value &&
        use.path !== after.path &&
        use.from === use.to,
    );
  return z
    .object({
      resultId: z.literal(result.id),
      current: z.literal(true),
      baseSha: z.literal(scope.base),
      headSha: z.literal(scope.head),
      relatedCode: z.object({
        callers: z.array(caller),
        gaps: z.array(z.enum(CallerGaps)),
      }),
    })
    .transform((response) => response.relatedCode);
}
