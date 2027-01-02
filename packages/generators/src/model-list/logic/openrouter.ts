import type OpenAI from "openai";
import { z } from "zod/v4";
import { createOpenAiClient } from "../../adapters/openai";
import { classifyOpenAiError } from "../../adapters/openaiCore";
import { GeneratorError, GeneratorErrorKinds } from "../../contract/errors";
import { MODEL_LIST_MAX_PAGES, MODEL_LIST_TIMEOUT_MS } from "../consts";
import type {
  ListProviderModelsOptions,
  ModelSource,
  ProviderModel,
} from "../types";
import { isMissingEndpoint, readIsoTime } from "../utils";

const KEY_PATH = "/key";
const MODELS_PATH = "/models";
const UNRECOGNIZED_LIST = "OpenRouter /models returned an unrecognized shape";
// Only the query of a next link is read, so the base it is parsed against is never requested.
const LINK_PARSE_BASE = "https://next-link.invalid";
const WHOLE_NUMBER = /^\d{1,9}$/;
// The order the stored list leads with. It only reorders: the list stays whole.
const LIST_ORDER = { sort: "top-weekly" } as const;
const STRUCTURED_OUTPUT_PARAMETER = "structured_outputs";

const pageSchema = z.object({
  data: z.array(z.unknown()),
  links: z.object({ next: z.string().nullish() }).nullish(),
});

const modelSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional().catch(undefined),
  created: z.unknown().optional(),
  expiration_date: z.unknown().optional(),
  supported_parameters: z.array(z.string()).optional().catch(undefined),
});

interface PageQuery {
  readonly offset: number;
  readonly limit: number;
}

function readWholeNumber(raw: string | null): number | undefined {
  return raw !== null && WHOLE_NUMBER.test(raw) ? Number(raw) : undefined;
}

/**
 * The next page's `offset` and `limit` out of a `links.next`. Only the two
 * numbers are taken: the link's own host and path are never requested, so a
 * list cannot send the key anywhere but the pinned host. A link that does
 * not move past `after` ends the list.
 */
export function readNextPageQuery(
  next: string | null | undefined,
  after: number,
): PageQuery | undefined {
  if (
    next === null ||
    next === undefined ||
    !URL.canParse(next, LINK_PARSE_BASE)
  ) {
    return undefined;
  }
  const params = new URL(next, LINK_PARSE_BASE).searchParams;
  const offset = readWholeNumber(params.get("offset"));
  const limit = readWholeNumber(params.get("limit"));
  if (offset === undefined || limit === undefined || offset <= after) {
    return undefined;
  }
  return { offset, limit };
}

function toProviderModel(entry: unknown): ProviderModel | undefined {
  const parsed = modelSchema.safeParse(entry);
  if (!parsed.success) {
    return undefined;
  }
  const { id, name, created, expiration_date, supported_parameters } =
    parsed.data;
  return {
    id,
    displayName: name,
    releasedAt: readIsoTime(created),
    retiresAt: readIsoTime(expiration_date),
    supportsStructuredOutput: supported_parameters?.includes(
      STRUCTURED_OUTPUT_PARAMETER,
    ),
  };
}

/**
 * OpenRouter answers `/models` to any caller, so the list proves no key.
 * `/key` answers 401 for a key it does not know. A gateway with no `/key`
 * (404 or 405) is left to the list.
 */
async function proveKey(client: OpenAI, timeout: number): Promise<void> {
  try {
    await client.get(KEY_PATH, { timeout });
  } catch (error) {
    if (!isMissingEndpoint(error)) {
      throw error;
    }
  }
}

async function listModels(
  client: OpenAI,
  timeout: number,
): Promise<ProviderModel[]> {
  const models: ProviderModel[] = [];
  let query: PageQuery | undefined;
  for (let fetched = 0; fetched < MODEL_LIST_MAX_PAGES; fetched += 1) {
    const payload: unknown = await client.get(MODELS_PATH, {
      query: { ...LIST_ORDER, ...query },
      timeout,
    });
    const page = pageSchema.safeParse(payload);
    if (!page.success) {
      throw new GeneratorError(GeneratorErrorKinds.CONFIG, UNRECOGNIZED_LIST);
    }
    for (const entry of page.data.data) {
      const model = toProviderModel(entry);
      if (model !== undefined) {
        models.push(model);
      }
    }
    query = readNextPageQuery(page.data.links?.next, query?.offset ?? 0);
    if (query === undefined) {
      break;
    }
  }
  return models;
}

/** OpenRouter's `GET /key`, then `GET /models`, paged by `links.next`. It has no lookup by id. */
export function createOpenRouterModelSource(
  options: ListProviderModelsOptions,
): ModelSource {
  const client = createOpenAiClient({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    fetch: options.fetch,
    maxRetries: options.maxRetries,
  });
  const timeout = options.timeoutMs ?? MODEL_LIST_TIMEOUT_MS;
  return {
    list: async (): Promise<ProviderModel[]> => {
      await proveKey(client, timeout);
      return listModels(client, timeout);
    },
    classify: classifyOpenAiError,
  };
}
