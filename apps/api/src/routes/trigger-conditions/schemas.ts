import {
  TriggerConditionsTryBounds,
  TriggerConditionsTryQueryKeys,
} from "contract";
import { z } from "zod/v4";
import { prNumberSchema, repoIdSchema } from "../wire-bounds";

/** The draft's JSON text, parsed; text that is not JSON is a malformed request. */
const draftSchema = z
  .string()
  .max(TriggerConditionsTryBounds.DRAFT_MAX_LENGTH)
  .transform((raw, ctx) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed;
    } catch {
      ctx.addIssue({ code: "custom", message: "draft is not JSON" });
      return z.NEVER;
    }
  });

/** `try-trigger-conditions`: which pull request, and the unsaved block to judge it on. */
export const tryQuerySchema = z.strictObject({
  [TriggerConditionsTryQueryKeys.REPO_ID]: repoIdSchema,
  [TriggerConditionsTryQueryKeys.PR_NUMBER]: prNumberSchema,
  [TriggerConditionsTryQueryKeys.DRAFT]: draftSchema,
});
