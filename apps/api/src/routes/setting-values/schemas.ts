import { effortSchema } from "generators/generator-config";
import { Providers } from "types/generator-config";
import { z } from "zod/v4";
import { wireRevisionSchema } from "../allowed-lists/schemas";

/**
 * A save's body as the wire carries it. `value` is any JSON here, so a body
 * of the right shape whose value breaks the setting's rule answers that
 * setting's own code, not `invalid-request`.
 */
export const settingValueBodySchema = z.strictObject({
  value: z.json(),
  readRevision: wireRevisionSchema,
});

/**
 * The generator form's value: a provider and effort this release knows, and
 * any text as the model, so a model id the provider refuses answers
 * `generator-model-invalid` rather than `invalid-request`.
 */
export const generatorChoiceSchema = z.strictObject({
  provider: z.enum(Providers),
  model: z.string().optional(),
  effort: effortSchema.optional(),
});
