// The generator settings an Operator saves: the provider with its model and
// effort as one form, and each tuning knob and CLI timer on its own. The
// provider, effort and `fullRegeneration` words are the generator block's own
// vocabulary, which the `generators` package owns. A revision is a decimal
// string, as on the other settings.
import { SaveEffects, type SaveEffect } from "types/instance-settings";

/** The generator form as one stored row: absent `model` or `effort` is the provider's default. */
export interface GeneratorChoice {
  readonly provider: string;
  readonly model?: string;
  readonly effort?: string;
}

/** `set-generator`: the provider, its model and its effort, saved together. */
export interface SetGeneratorBody {
  readonly value: GeneratorChoice;
  readonly readRevision: string;
}

export interface GeneratorSavedResponse {
  readonly revision: string;
  readonly value: GeneratorChoice;
}

/**
 * A knob or a CLI timer: `fullRegeneration` (a word), `detailConcurrency`,
 * `hugeSpanRatio` and the timers in milliseconds (numbers),
 * `revisionNarrative` and `forceMultiCall` (on or off). `null` is not set,
 * so the generation's own default applies.
 */
export interface SetGeneratorKnobBody<Value extends string | number | boolean> {
  readonly value: Value | null;
  readonly readRevision: string;
}

export interface GeneratorKnobSavedResponse<
  Value extends string | number | boolean,
> {
  readonly revision: string;
  readonly value: Value | null;
}

/**
 * What a save of the generator form does to the Instance's guard. A changed
 * provider or model is loosening: it moves the instance's spend onto another
 * provider or model. A change of effort alone, or nothing changed, is
 * neither. The server judges it against the value in effect; the page judges
 * it against the value it read, to know whether to ask for the host
 * passphrase first.
 */
export function decideGeneratorEffect(
  current: GeneratorChoice,
  next: GeneratorChoice,
): SaveEffect {
  const movesModel =
    current.provider !== next.provider || current.model !== next.model;
  return movesModel ? SaveEffects.LOOSENING : SaveEffects.NEITHER;
}
