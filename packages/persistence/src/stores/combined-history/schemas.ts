import { COMBINED_LIMITS } from "brief-core/combined-answer";
import { DiffSides, PassageKinds } from "types";
import {
  CombinedVisualChanges,
  CombinedVisualKinds,
  CombinedVisualTones,
} from "types/combined";
import { z } from "zod/v4";
import { ObservationKinds } from "./types";

export const MAX_OBSERVATION_LENGTH = 32_768;
export const RequestSchema = z.object({
  pr: z.object({ title: z.string(), description: z.string() }),
});
export const ObservationSchema = z.strictObject({
  kind: z.enum(ObservationKinds),
  reference: z.string().min(1),
  author: z.string().exactOptional(),
  url: z.string().exactOptional(),
  text: z.string().max(MAX_OBSERVATION_LENGTH),
  limited: z.boolean(),
});

const MAX_PASSAGE_ROWS = 20;
// Answers migrated from the Markdown reply had one limit, 150 words in all, so a
// single text or table may be longer than the reader now keeps.
const MAX_TEXT_LENGTH = 4_000;
const MAX_TABLE_SIZE = 75;
const MIN_CHOICES = 2;
const Line = z.int().positive();
const NonEmpty = z.string().min(1);
const Text = NonEmpty.max(MAX_TEXT_LENGTH);
const Passage = z
  .strictObject({
    kind: z.enum(PassageKinds),
    path: NonEmpty,
    ref: NonEmpty,
    side: z.enum(DiffSides),
    hunk: z.int().nonnegative(),
    startId: Line,
    endId: Line,
    startLine: Line,
    endLine: Line,
    lines: z.array(z.string()).min(1).max(MAX_PASSAGE_ROWS),
    label: Text.exactOptional(),
  })
  .refine(
    (passage) =>
      passage.endLine - passage.startLine + 1 === passage.lines.length &&
      passage.endId - passage.startId + 1 >= passage.lines.length,
  );
const Side = z
  .array(
    z.strictObject({
      text: Text,
      change: z.enum(CombinedVisualChanges).exactOptional(),
    }),
  )
  .min(1)
  .max(COMBINED_LIMITS.ROWS);
const Rows = z
  .array(
    z.strictObject({
      label: Text,
      result: Text,
      tone: z.enum(CombinedVisualTones),
    }),
  )
  .min(1)
  .max(COMBINED_LIMITS.ROWS);
const State = z.strictObject({
  label: Text,
  rows: Rows,
  note: Text.exactOptional(),
});
const Step = z.strictObject({
  label: Text,
  detail: Text.exactOptional(),
  tone: z.enum(CombinedVisualTones).exactOptional(),
});
const Visual = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal(CombinedVisualKinds.COMPARISON),
    caption: Text,
    before: Side,
    after: Side,
  }),
  z.strictObject({
    kind: z.literal(CombinedVisualKinds.RESULTS),
    caption: Text,
    rows: Rows,
  }),
  z.strictObject({
    kind: z.literal(CombinedVisualKinds.STATES),
    caption: Text,
    states: z.array(State).min(MIN_CHOICES).max(COMBINED_LIMITS.STATES),
  }),
  z.strictObject({
    kind: z.literal(CombinedVisualKinds.STEPS),
    caption: Text,
    steps: z.array(Step).min(MIN_CHOICES).max(COMBINED_LIMITS.STEPS),
  }),
  z
    .strictObject({
      kind: z.literal(CombinedVisualKinds.TABLE),
      caption: Text,
      columns: z.array(Text).min(MIN_CHOICES).max(MAX_TABLE_SIZE),
      rows: z.array(z.array(Text)).min(1).max(MAX_TABLE_SIZE),
    })
    .refine(({ columns, rows }) =>
      rows.every((row) => row.length === columns.length),
    ),
]);
const Outcome = z.strictObject({
  id: NonEmpty,
  title: Text,
  explanation: Text,
  how: Text.exactOptional(),
  visual: Visual.exactOptional(),
  first: Passage,
  related: z.array(Passage),
  gaps: z.array(z.string()),
});
const Source = z.strictObject({
  kind: z.enum(ObservationKinds),
  reference: NonEmpty,
  version: NonEmpty,
  observedAt: z.iso.datetime(),
  limitation: z.string().exactOptional(),
});
export const StoredResultSchema = z.strictObject({
  mergeBaseSha: NonEmpty,
  briefDigest: NonEmpty,
  packetDigest: NonEmpty,
  configurationDigest: NonEmpty,
  promptDigest: NonEmpty,
  filterDigest: NonEmpty,
  provider: NonEmpty,
  model: NonEmpty,
  effort: NonEmpty,
  sources: z.array(Source).min(1).max(100),
  answer: z.strictObject({
    headline: Text,
    summary: z.string().max(MAX_TEXT_LENGTH),
    area: Text.exactOptional(),
    why: Text.exactOptional(),
    outcomes: z.array(Outcome).min(1).max(COMBINED_LIMITS.OUTCOMES),
    omitted: z.int().positive().exactOptional(),
  }),
});
export type StoredCombinedResult = z.infer<typeof StoredResultSchema> & {
  readonly id: string;
  readonly baseSha: string;
  readonly headSha: string;
  readonly headIndex: number;
  readonly generatedAt: string;
};
