import { DiffSides, PassageKinds } from "types";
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

const MAX_PASSAGE_ROWS = 12;
const MAX_OUTCOMES = 8;
const Line = z.int().positive();
const NonEmpty = z.string().min(1);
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
  })
  .refine(
    (passage) =>
      passage.endLine - passage.startLine + 1 === passage.lines.length &&
      passage.endId - passage.startId + 1 === passage.lines.length,
  );
const Outcome = z.strictObject({
  id: NonEmpty,
  title: NonEmpty,
  explanation: NonEmpty,
  table: z.array(z.array(z.string())).exactOptional(),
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
    lead: NonEmpty,
    outcomes: z.array(Outcome).min(1).max(MAX_OUTCOMES),
  }),
});
export type StoredCombinedResult = z.infer<typeof StoredResultSchema> & {
  readonly id: string;
  readonly baseSha: string;
  readonly headSha: string;
  readonly headIndex: number;
  readonly generatedAt: string;
};
