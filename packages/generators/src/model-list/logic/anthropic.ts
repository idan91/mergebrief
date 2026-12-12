import { ModelLifecycles } from "types/connections";
import { z } from "zod/v4";
import {
  classifySdkError,
  createAnthropicClient,
} from "../../adapters/anthropic";
import { ANTHROPIC_PAGE_LIMIT, MODEL_LIST_TIMEOUT_MS } from "../consts";
import type {
  ListProviderModelsOptions,
  ModelSource,
  ProviderModel,
} from "../types";
import {
  answersById,
  collectPages,
  isIdentifiedModel,
  readIsoTime,
} from "../utils";

/**
 * What a listed model says beyond its id. The installed SDK's types predate
 * some of these, so each is read off the raw item, and one that does not
 * parse reads as absent instead of dropping the model.
 */
const factsSchema = z.object({
  display_name: z.string().optional().catch(undefined),
  created_at: z.unknown().optional(),
  retires_at: z.unknown().optional(),
  line: z.string().min(1).optional().catch(undefined),
  lifecycle: z.enum(ModelLifecycles).optional().catch(undefined),
  capabilities: z
    .object({ structured_outputs: z.object({ supported: z.boolean() }) })
    .optional()
    .catch(undefined),
});

function toProviderModel(listed: { id: string }): ProviderModel {
  const facts = factsSchema.parse(listed);
  return {
    id: listed.id,
    displayName: facts.display_name,
    releasedAt: readIsoTime(facts.created_at),
    retiresAt: readIsoTime(facts.retires_at),
    line: facts.line,
    lifecycle: facts.lifecycle,
    supportsStructuredOutput: facts.capabilities?.structured_outputs.supported,
  };
}

/**
 * Anthropic's `GET /v1/models`, paged by `after_id`, and `GET /v1/models/{id}`,
 * which also answers an alias. With no lifecycle filter the list leaves out
 * retired models.
 */
export function createAnthropicModelSource(
  options: ListProviderModelsOptions,
): ModelSource {
  const client = createAnthropicClient({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    fetch: options.fetch,
    maxRetries: options.maxRetries,
  });
  const timeout = options.timeoutMs ?? MODEL_LIST_TIMEOUT_MS;
  return {
    list: async (): Promise<ProviderModel[]> => {
      const first = await client.models.list(
        { limit: ANTHROPIC_PAGE_LIMIT },
        { timeout },
      );
      const listed = await collectPages(first);
      return listed.filter(isIdentifiedModel).map(toProviderModel);
    },
    retrieve: (model) =>
      answersById(() => client.models.retrieve(model, {}, { timeout })),
    classify: classifySdkError,
  };
}
