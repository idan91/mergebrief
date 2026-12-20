import { combinedProviderRoutingSchema } from "../config/generator-config";
import { CombinedModels } from "types/combined";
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

interface CombinedEndpoint {
  readonly url: string;
  readonly countUrl?: string;
}

export function findCombinedEndpoint(
  provider: Provider,
): CombinedEndpoint | undefined {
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

export interface CombinedRoute {
  readonly provider: Provider;
  readonly model: string;
  readonly effort: Effort;
  readonly providerRouting?: Readonly<Record<string, unknown>> | undefined;
}

// Only standard-context rates are covered by the single tariff in the policy.
export const OPENAI_COMBINED_ROUTE = {
  transport: {
    provider: Providers.OPENAI,
    model: CombinedModels.ASTRA,
    effort: Efforts.MEDIUM,
    limits: {
      inputTokens: 272_000,
      outputTokens: 128_000,
      totalTokens: 400_000,
      timeoutMs: 300_000,
    },
    singleAttempt: true,
    inclusiveOutput: true,
    hardDeadline: true,
    subscription: false,
  },
  // The full serialized byte allowance includes framing. The worker checks the
  // provider count against that same allowance before reserving a generation.
  framingTokens: 0,
  enforcesInputLimit: true,
} as const;

export function acceptsCombinedRouting(
  routing: CombinedRoute["providerRouting"],
): boolean {
  return (
    routing === undefined ||
    combinedProviderRoutingSchema.safeParse(routing).success
  );
}

export function matchesCombinedOrigin(
  provider: Provider,
  host: string,
): boolean {
  const endpoint = findCombinedEndpoint(provider);
  if (!endpoint) {
    return false;
  }
  return new URL(endpoint.url).origin === host;
}

function buildAnthropicInput(packet: string, route: CombinedRoute) {
  return {
    model: route.model,
    messages: [{ role: "user", content: packet }],
    output_config: { effort: route.effort },
    thinking: { type: "adaptive" },
  };
}

export function renderCombinedCount(
  packet: string,
  route?: CombinedRoute,
): string {
  if (route?.provider === Providers.ANTHROPIC) {
    return JSON.stringify(buildAnthropicInput(packet, route));
  }
  if (route && route.provider !== Providers.OPENAI) {
    throw new TypeError("Combined route has no native input count");
  }
  return JSON.stringify({
    model: route?.model ?? CombinedModels.ASTRA,
    reasoning: route && { effort: route.effort },
    input: packet,
    tools: [],
    tool_choice: "none",
    truncation: "disabled",
  });
}

/** The packet already includes the frozen instructions, metadata and every numbered row. */
export function renderCombinedBody(
  packet: string,
  maxOutputTokens: number,
  route: CombinedRoute = OPENAI_COMBINED_ROUTE.transport,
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
      reasoning: { effort: route.effort },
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
    throw new TypeError("Combined route has no HTTP body");
  }
  return JSON.stringify({
    model: route.model,
    reasoning: { effort: route.effort },
    input: packet,
    max_output_tokens: maxOutputTokens,
    truncation: "disabled",
    store: false,
    tools: [],
    tool_choice: "none",
    stream: false,
  });
}
