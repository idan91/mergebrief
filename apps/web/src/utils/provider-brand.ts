import { Providers, type Provider } from "types/generator-config";
import { IconNames, type IconName } from "@web/components/Icon/types";

/** A provider as the picker shows it: its brand's name and mark. */
interface ProviderBrand {
  /** The same in every language. */
  readonly name: string;
  readonly mark: IconName;
}

/** Codex publishes no mark of its own, so a terminal stands in, as on a brief's provenance. */
export const PROVIDER_BRANDS: Readonly<Record<Provider, ProviderBrand>> = {
  [Providers.ANTHROPIC]: { name: "Anthropic", mark: IconNames.ANTHROPIC },
  [Providers.CLAUDE_CODE]: { name: "Claude Code", mark: IconNames.CLAUDE_CODE },
  [Providers.CODEX]: { name: "Codex", mark: IconNames.TERMINAL },
  [Providers.CURSOR]: { name: "Cursor", mark: IconNames.CURSOR },
  [Providers.OPENAI]: { name: "OpenAI", mark: IconNames.OPENAI },
  [Providers.OPENROUTER]: { name: "OpenRouter", mark: IconNames.OPENROUTER },
};

export function isProvider(value: unknown): value is Provider {
  return Object.values(Providers).some((provider) => provider === value);
}
