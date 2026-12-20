import {
  ReviewPlanChoices,
  ReviewPlanStatuses,
  ReviewPlanTargetKinds,
} from "types/reviews";
import { z } from "zod/v4";
import { buildOpenEnumSchema } from "@web/utils/open-enum";

const reference = z.string().min(1);
const revision = z
  .object({
    baseSha: reference,
    headSha: reference,
    headIndex: z.int().positive(),
  })
  .readonly();
const placement = z
  .object({
    revision,
    target: z
      .object({
        kind: buildOpenEnumSchema(ReviewPlanTargetKinds),
        id: reference,
      })
      .readonly(),
    evidence: z.array(reference).readonly(),
    assumptions: z.array(reference).readonly(),
  })
  .readonly();
export const planSchema = z
  .object({
    id: reference,
    version: z.int().positive(),
    original: placement,
    lastVerified: placement,
    decidedAtRevision: revision,
    choice: buildOpenEnumSchema(ReviewPlanChoices),
    status: buildOpenEnumSchema(ReviewPlanStatuses),
    wording: z.string().exactOptional(),
    attribution: z
      .object({
        checker: reference.exactOptional(),
        recorder: reference.exactOptional(),
        decisionMaker: reference.exactOptional(),
      })
      .readonly()
      .exactOptional(),
  })
  .readonly();
export const plansSchema = z.object({ plans: z.array(planSchema) });
export const setPlanSchema = z.object({ plan: planSchema });
export const clearPlanSchema = z.object({ version: z.int().positive() });
