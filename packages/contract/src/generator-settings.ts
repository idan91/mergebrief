// The generator settings an Operator saves: the provider with its model and
// effort as one form, and each tuning knob and CLI timer on its own. A
// revision is a decimal string, as on the other settings.
import type {
  Effort,
  FullRegeneration,
  Provider,
} from "types/generator-config";
import { SaveEffects, type SaveEffect } from "types/instance-settings";
import type { SettingSaveBody, SettingSavedResponse } from "./setting-values";

/** The generator form as one stored row: absent `model` or `effort` is the provider's default. */
export interface GeneratorChoice {
  readonly provider: Provider;
  readonly model?: string;
  readonly effort?: Effort;
}

/** `set-generator`: the provider, its model and its effort, saved together. */
export type SetGeneratorBody = SettingSaveBody<GeneratorChoice>;

export type GeneratorSavedResponse = SettingSavedResponse<GeneratorChoice>;

/**
 * A knob or a CLI timer: `fullRegeneration` (a word), `detailConcurrency`,
 * `hugeSpanRatio` and the timers in milliseconds (numbers),
 * `revisionNarrative` and `forceMultiCall` (on or off). `null` is not set,
 * so the generation's own default applies.
 */
export type SetGeneratorKnobBody<
  Value extends FullRegeneration | number | boolean,
> = SettingSaveBody<Value | null>;

export type GeneratorKnobSavedResponse<
  Value extends FullRegeneration | number | boolean,
> = SettingSavedResponse<Value | null>;

/** A changed provider or model is loosening: it moves the instance's spend. */
export function decideGeneratorEffect(
  current: GeneratorChoice,
  next: GeneratorChoice,
): SaveEffect {
  const movesModel =
    current.provider !== next.provider || current.model !== next.model;
  return movesModel ? SaveEffects.LOOSENING : SaveEffects.NEITHER;
}
