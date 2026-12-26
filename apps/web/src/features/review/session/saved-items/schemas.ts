import { SavedItemStatuses, SavedItemTargetKinds } from "types/reviews";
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
        kind: buildOpenEnumSchema(SavedItemTargetKinds),
        id: reference,
      })
      .readonly(),
    evidence: z.array(reference).readonly(),
    assumptions: z.array(reference).readonly(),
  })
  .readonly();
export const savedItemSchema = z
  .object({
    id: reference,
    version: z.int().positive(),
    original: placement,
    lastVerified: placement,
    decidedAtRevision: revision,
    status: buildOpenEnumSchema(SavedItemStatuses),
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
export const savedItemsSchema = z.object({ items: z.array(savedItemSchema) });
export const setSavedItemSchema = z.object({ item: savedItemSchema });
export const clearSavedItemSchema = z.object({ version: z.int().positive() });
