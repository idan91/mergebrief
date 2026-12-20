import { DEFAULT_OPENAI_BASE_URL } from "../config/consts";
import { CombinedModels } from "types/combined";
import { Efforts } from "types/generator-config";

export const COMBINED_ORIGIN = new URL(DEFAULT_OPENAI_BASE_URL).origin;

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
