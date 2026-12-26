import {
  ReviewPlanChoices,
  ReviewPlanTargetKinds,
  ReviewPlanStatuses,
} from "types/reviews";
import { z } from "zod/v4";

const reference = z.string().min(1);
const revision = z.strictObject({
  baseSha: reference,
  headSha: reference,
  headIndex: z.int().positive(),
});
const placement = z.strictObject({
  revision,
  target: z.strictObject({
    kind: z.enum(ReviewPlanTargetKinds),
    id: reference,
  }),
  evidence: z.array(reference),
  assumptions: z.array(reference),
});

export const ReviewPlanBodySchema = z.strictObject({
  original: placement,
  lastVerified: placement,
  status: z.enum(ReviewPlanStatuses),
  decidedAtRevision: revision,
  choice: z.enum(ReviewPlanChoices),
  wording: z.string().exactOptional(),
  attribution: z
    .strictObject({
      checker: reference.exactOptional(),
      decisionMaker: reference.exactOptional(),
      recorder: reference.exactOptional(),
    })
    .exactOptional(),
});
