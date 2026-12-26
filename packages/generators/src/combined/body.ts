import { CombinedModels } from "types/combined";
import { Efforts } from "types/generator-config";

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
