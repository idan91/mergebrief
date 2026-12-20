import { DEFAULT_OPENAI_BASE_URL } from "../config/consts";
import { CombinedModels } from "types/combined";
import { Efforts, Providers } from "types/generator-config";

export const COMBINED_ORIGIN = new URL(DEFAULT_OPENAI_BASE_URL).origin;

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

export function renderCombinedCount(packet: string): string {
  return JSON.stringify({
    model: CombinedModels.ASTRA,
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
): string {
  return JSON.stringify({
    model: CombinedModels.ASTRA,
    reasoning: { effort: Efforts.MEDIUM },
    input: packet,
    max_output_tokens: maxOutputTokens,
    truncation: "disabled",
    store: false,
    tools: [],
    tool_choice: "none",
    stream: false,
  });
}
