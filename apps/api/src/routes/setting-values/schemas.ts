import { effortSchema } from "generators/generator-config";
import { Providers } from "types/generator-config";
import { z } from "zod/v4";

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
