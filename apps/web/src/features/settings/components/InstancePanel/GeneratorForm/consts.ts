import { ApiErrorCodes } from "contract";
import {
  Efforts,
  Providers,
  SettingsPassphraseLimits,
  type Effort,
  type Provider,
} from "types";

import { IconNames } from "@web/components/Icon/types";
import type { ValueSaveCopy } from "../value-save/types";
import type { ProviderBrand } from "./types";

/** Codex publishes no mark of its own, so a terminal stands in, as on a brief's provenance. */
export const PROVIDER_BRANDS: Readonly<Record<Provider, ProviderBrand>> = {
  [Providers.ANTHROPIC]: { name: "Anthropic", mark: IconNames.ANTHROPIC },
  [Providers.CLAUDE_CODE]: { name: "Claude Code", mark: IconNames.CLAUDE_CODE },
  [Providers.CODEX]: { name: "Codex", mark: IconNames.TERMINAL },
  [Providers.CURSOR]: { name: "Cursor", mark: IconNames.CURSOR },
  [Providers.OPENAI]: { name: "OpenAI", mark: IconNames.OPENAI },
  [Providers.OPENROUTER]: { name: "OpenRouter", mark: IconNames.OPENROUTER },
};

/** The providers a save must name a model for, mirroring the server's own rule. */
export const MODEL_REQUIRED_PROVIDERS: readonly Provider[] = [
  Providers.OPENAI,
  Providers.OPENROUTER,
];

export const EFFORT_CHOICES: readonly Effort[] = [
  Efforts.LOW,
  Efforts.MEDIUM,
  Efforts.HIGH,
];

/** The effort a run takes when none is saved, as the worker applies it. */
export const WORKER_DEFAULT_EFFORT: Effort = Efforts.MEDIUM;

export const GENERATOR_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.generator-model-invalid" },
  passphraseLocked: {
    key: "instance.generator.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
  refusals: {
    [ApiErrorCodes.GENERATOR_MODEL_INVALID]: {
      key: "pulls.briefError.generator-model-invalid",
    },
    [ApiErrorCodes.PROVIDER_NOT_CONNECTED]: {
      key: "pulls.briefError.provider-not-connected",
    },
    [ApiErrorCodes.MODEL_NOT_LISTED]: {
      key: "pulls.briefError.model-not-listed",
    },
    [ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE]: {
      key: "pulls.briefError.cli-providers-unavailable",
    },
  },
};

/** How often the page reads the list's time after a Refresh: from the first gap to the last, then it stops. */
export const RefreshPollBounds = {
  MIN_MS: 1_000,
  MAX_MS: 8_000,
  GIVE_UP_MS: 60_000,
} as const;
