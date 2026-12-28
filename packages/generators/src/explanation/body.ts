import { explanationProviderRoutingSchema } from "../config/generator-config";
import { ExplanationModels } from "types/explanation";
import {
  Efforts,
  Providers,
  type Provider,
  type Effort,
} from "types/generator-config";
import {
  DEFAULT_ANTHROPIC_BASE_URL,
  DEFAULT_OPENAI_BASE_URL,
  OPENROUTER_BASE_URL,
} from "../config/consts";

const OPENAI_ENDPOINT = `${DEFAULT_OPENAI_BASE_URL}/responses`;
const ANTHROPIC_ENDPOINT = `${DEFAULT_ANTHROPIC_BASE_URL}/v1/messages`;

/** Measured on finished explanations. Text far denser than code can need fewer. */
export const EXPLANATION_BYTES_PER_TOKEN = 2;

export function countExplanationTokens(byteLength: number): number {
  return Math.ceil(byteLength / EXPLANATION_BYTES_PER_TOKEN);
}

export function estimateExplanationTokens(text: string): number {
  const { byteLength } = new TextEncoder().encode(text);
  return countExplanationTokens(byteLength);
}

interface ExplanationEndpoint {
  readonly url: string;
  readonly countUrl?: string;
}

export function findExplanationEndpoint(
  provider: Provider,
): ExplanationEndpoint | undefined {
  switch (provider) {
    case Providers.OPENAI:
      return {
        url: OPENAI_ENDPOINT,
        countUrl: `${OPENAI_ENDPOINT}/input_tokens`,
      };
    case Providers.ANTHROPIC:
      return {
        url: ANTHROPIC_ENDPOINT,
        countUrl: `${ANTHROPIC_ENDPOINT}/count_tokens`,
      };
    case Providers.OPENROUTER:
      return { url: `${OPENROUTER_BASE_URL}/chat/completions` };
    default:
      return undefined;
  }
}

export interface ExplanationRoute {
  readonly provider: Provider;
  readonly model: string;
  readonly effort: Effort;
  readonly providerRouting?: Readonly<Record<string, unknown>> | undefined;
}

/** A route on the wire, where a model without a reasoning setting has no effort. */
export type WireRoute = Omit<ExplanationRoute, "effort"> &
  Partial<Pick<ExplanationRoute, "effort">>;

// The route of a request that names none.
export const OPENAI_EXPLANATION_ROUTE = {
  transport: {
    provider: Providers.OPENAI,
    model: ExplanationModels.ASTRA,
    effort: Efforts.MEDIUM,
  },
} as const;

export function acceptsExplanationRouting(
  routing: ExplanationRoute["providerRouting"],
): boolean {
  return (
    routing === undefined ||
    explanationProviderRoutingSchema.safeParse(routing).success
  );
}

export function matchesExplanationOrigin(
  provider: Provider,
  host: string,
): boolean {
  const endpoint = findExplanationEndpoint(provider);
  if (!endpoint) {
    return false;
  }
  return new URL(endpoint.url).origin === host;
}

function buildReasoning({ effort }: WireRoute) {
  return effort && { effort };
}

function buildAnthropicInput(packet: string, route: WireRoute) {
  return {
    model: route.model,
    messages: [{ role: "user", content: packet }],
    output_config: { effort: route.effort },
    thinking: { type: "adaptive" },
  };
}

export function renderExplanationCount(
  packet: string,
  route?: WireRoute,
): string {
  if (route?.provider === Providers.ANTHROPIC) {
    return JSON.stringify(buildAnthropicInput(packet, route));
  }
  if (route && route.provider !== Providers.OPENAI) {
    throw new TypeError("Explanation route has no native input count");
  }
  return JSON.stringify({
    model: route?.model ?? ExplanationModels.ASTRA,
    reasoning: route && buildReasoning(route),
    input: packet,
    tools: [],
    tool_choice: "none",
    truncation: "disabled",
  });
}

/** The packet already includes the frozen instructions, metadata and every numbered row. */
export function renderExplanationBody(
  packet: string,
  maxOutputTokens: number,
  route: WireRoute = OPENAI_EXPLANATION_ROUTE.transport,
): string {
  if (route.provider === Providers.ANTHROPIC) {
    return JSON.stringify({
      ...buildAnthropicInput(packet, route),
      max_tokens: maxOutputTokens,
      stream: false,
    });
  }
  if (route.provider === Providers.OPENROUTER) {
    return JSON.stringify({
      model: route.model,
      messages: [{ role: "user", content: packet }],
      reasoning: buildReasoning(route),
      max_tokens: maxOutputTokens,
      stream: false,
      transforms: [],
      plugins: [],
      provider: {
        ...route.providerRouting,
        data_collection: "deny",
        require_parameters: true,
        allow_fallbacks: false,
      },
    });
  }
  if (route.provider !== Providers.OPENAI) {
    throw new TypeError("Explanation route has no HTTP body");
  }
  return JSON.stringify({
    model: route.model,
    reasoning: buildReasoning(route),
    input: packet,
    max_output_tokens: maxOutputTokens,
    truncation: "disabled",
    store: false,
    tools: [],
    tool_choice: "none",
    stream: false,
  });
}
