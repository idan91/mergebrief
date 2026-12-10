import { ConnectionTypes, InstanceConfigKeys } from "types";

import { IconNames } from "@web/components/Icon/types";
import type { ModelProvider } from "./types";

/** How often the Connections read asks again while a saved key waits for its check. */
export const CONNECTIONS_POLL_MS = 3000;

/** The model providers, in the Connections list's order. */
export const MODEL_PROVIDERS: readonly ModelProvider[] = [
  {
    type: ConnectionTypes.ANTHROPIC,
    configKey: InstanceConfigKeys.ANTHROPIC_KEY,
    name: "Anthropic",
    mark: IconNames.ANTHROPIC,
  },
  {
    type: ConnectionTypes.OPENROUTER,
    configKey: InstanceConfigKeys.OPENROUTER_KEY,
    name: "OpenRouter",
    mark: IconNames.OPENROUTER,
  },
  {
    type: ConnectionTypes.OPENAI,
    configKey: InstanceConfigKeys.OPENAI_KEY,
    name: "OpenAI",
    mark: IconNames.OPENAI,
  },
];
