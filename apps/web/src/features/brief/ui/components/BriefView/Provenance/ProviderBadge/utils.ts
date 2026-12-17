import type { Effort } from "types/generator-config";
import { MODEL_SUFFIX_LENGTH } from "./consts";
import type { ModelLabel } from "./types";

export function deriveModelLabel(
  model: string,
  effortName?: Effort,
): ModelLabel {
  const characters = Array.from(model);
  const tail = characters.slice(-MODEL_SUFFIX_LENGTH);
  const prefix = characters.slice(0, -MODEL_SUFFIX_LENGTH).join("");
  const suffix = tail.join("");
  const effort = effortName ? ` · ${effortName}` : "";
  const reserved = tail.length + effort.length;
  const prefixStyle = { maxInlineSize: `calc(100% - ${String(reserved)}ch)` };
  return { prefix, suffix, effort, prefixStyle };
}
