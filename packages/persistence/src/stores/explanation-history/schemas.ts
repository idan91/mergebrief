import {
  EXPLANATION_LIMITS,
  SPLIT_EXPLANATION_LIMITS,
} from "brief-core/explanation-answer";
import { isStoredMediaKey } from "brief-core/types";
import { DiffSides, PassageKinds } from "types";
import {
  ExplanationChangeTypes,
  ExplanationVisualChanges,
  ExplanationVisualKinds,
} from "types/explanation";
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
      change: z.enum(ExplanationVisualChanges).exactOptional(),
    }),
  )
  .min(1)
  .max(EXPLANATION_LIMITS.ROWS);
const Rows = z
  .array(z.strictObject({ label: Text, result: Text }))
  .min(1)
  .max(EXPLANATION_LIMITS.ROWS);
const Case = z.strictObject({ label: Text, before: Text, after: Text });
const Step = z.strictObject({
  label: Text,
  detail: Text.exactOptional(),
});
const MediaKey = z.string().refine(isStoredMediaKey);
const Visual = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal(ExplanationVisualKinds.COMPARISON),
    caption: Text,
    before: Side,
    after: Side,
  }),
  z.strictObject({
    kind: z.literal(ExplanationVisualKinds.CASES),
    caption: Text,
    rows: z.array(Case).min(MIN_CHOICES).max(EXPLANATION_LIMITS.ROWS),
  }),
  z.strictObject({
    kind: z.literal(ExplanationVisualKinds.PICTURES),
    caption: Text,
    before: MediaKey.exactOptional(),
    after: MediaKey,
  }),
  z.strictObject({
    kind: z.literal(ExplanationVisualKinds.RESULTS),
    caption: Text,
    rows: Rows,
  }),
  z.strictObject({
    kind: z.literal(ExplanationVisualKinds.STEPS),
    caption: Text,
    steps: z.array(Step).min(MIN_CHOICES).max(EXPLANATION_LIMITS.STEPS),
  }),
  z
    .strictObject({
      kind: z.literal(ExplanationVisualKinds.TABLE),
      caption: Text,
      columns: z.array(Text).min(MIN_CHOICES).max(MAX_TABLE_SIZE),
      rows: z.array(z.array(Text)).min(1).max(MAX_TABLE_SIZE),
    })
    .refine(({ columns, rows }) =>
      rows.every((row) => row.length === columns.length),
    ),
]);
const Node = z.strictObject({
  label: Text,
  detail: Text.exactOptional(),
  change: z.enum(ExplanationVisualChanges).exactOptional(),
});
const FlowStep = Node.extend({
  branch: z
    .strictObject({
      when: Text,
      steps: z.array(Node).min(1).max(EXPLANATION_LIMITS.BRANCH_STEPS),
    })
    .exactOptional(),
});
const Flow = z.strictObject({
  caption: Text,
  paths: z
    .array(
      z.strictObject({
        name: Text.exactOptional(),
        steps: z.array(FlowStep).min(MIN_CHOICES).max(EXPLANATION_LIMITS.STEPS),
      }),
    )
    .min(1)
    .max(EXPLANATION_LIMITS.PATHS),
});
const Outcome = z.strictObject({
  id: NonEmpty,
  title: Text,
  explanation: Text,
  how: Text.exactOptional(),
  visual: Visual.exactOptional(),
  first: Passage,
  related: z.array(Passage),
  gaps: z.array(z.string()),
  section: Line.exactOptional(),
});
const Smaller = z.strictObject({
  title: Text,
  text: Text,
  passage: Passage,
  section: Line.exactOptional(),
});
const Section = z.strictObject({ title: Text, text: Text });
const Answer = z
  .strictObject({
    headline: Text,
    summary: z.string().max(MAX_TEXT_LENGTH),
    type: z.enum(ExplanationChangeTypes).exactOptional(),
    area: Text.exactOptional(),
    why: Text.exactOptional(),
    check: z
      .strictObject({ text: Text, outcomeId: NonEmpty.exactOptional() })
      .exactOptional(),
    terms: z
      .array(z.strictObject({ term: Text, meaning: Text }))
      .min(1)
      .max(EXPLANATION_LIMITS.TERMS)
      .exactOptional(),
    flow: Flow.exactOptional(),
    outcomes: z.array(Outcome).min(1),
    smaller: z.array(Smaller).min(1).exactOptional(),
    sections: z
      .array(Section)
      .min(1)
      .max(SPLIT_EXPLANATION_LIMITS.SECTIONS)
      .exactOptional(),
    unexplained: z.array(Text).min(1).exactOptional(),
    omitted: z.int().positive().exactOptional(),
    shortened: z.array(NonEmpty).min(1).exactOptional(),
  })
  .refine(({ outcomes, smaller = [], sections = [] }) => {
    const parts = sections.length ? SPLIT_EXPLANATION_LIMITS.PARTS : 1;
    const changes = [...outcomes, ...smaller];
    const placed = changes.every(({ section }) => {
      if (!sections.length) {
        return section === undefined;
      }
      const hasSection = section !== undefined && section <= sections.length;
      return hasSection;
    });
    const fitsOutcomes = outcomes.length <= EXPLANATION_LIMITS.OUTCOMES * parts;
    const fitsSmaller =
      smaller.length <= EXPLANATION_LIMITS.SMALLER_CHANGES * parts;
    const valid = placed && fitsOutcomes && fitsSmaller;
    return valid;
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
  answer: Answer,
});
export type StoredExplanationResult = z.infer<typeof StoredResultSchema> & {
  readonly id: string;
  readonly baseSha: string;
  readonly headSha: string;
  readonly headIndex: number;
  readonly generatedAt: string;
};
