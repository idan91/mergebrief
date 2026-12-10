import type { TranslationKey } from "i18n";
import { Efforts, type Effort, type Provider, type ValueOf } from "types";

import type { IconName } from "@web/components/Icon/types";

/** What the form's three controls hold. An empty model and an absent effort each leave the provider's default. */
export interface GeneratorDraft {
  readonly provider: Provider;
  readonly model: string;
  readonly effort: Effort | undefined;
}

/** The effort control's options: the provider's own default, or one of the efforts. */
export const EffortChoices = {
  DEFAULT: "default",
  ...Efforts,
} as const;
export type EffortChoice = ValueOf<typeof EffortChoices>;

/** A provider as the picker shows it: its brand's name and mark. */
export interface ProviderBrand {
  /** The same in every language. */
  readonly name: string;
  readonly mark: IconName;
}

/** Whether a provider can be saved now. */
export interface ProviderOption {
  readonly provider: Provider;
  /** Present when it cannot: why, in words. */
  readonly unavailableKey?: TranslationKey | undefined;
}

/** How the model is chosen for the provider in the form. */
export const ModelFieldKinds = {
  /** The stored list is being read. */
  LOADING: "loading",
  /** A search over the stored list; no typed id. */
  LIST: "list",
  /** A typed id: a CLI provider, or an API provider with no list stored. */
  TYPED: "typed",
} as const;
export type ModelFieldKind = ValueOf<typeof ModelFieldKinds>;

/** Where a Refresh of the model list stands. */
export const RefreshPhases = {
  IDLE: "idle",
  /** The request is on the wire. */
  ASKING: "asking",
  /** Accepted; the page reads the list's time until it moves. */
  WAITING: "waiting",
  LANDED: "landed",
  /** Accepted, but the time had not moved when the page stopped reading it. */
  SLOW: "slow",
  REFUSED: "refused",
} as const;
export type RefreshPhase = ValueOf<typeof RefreshPhases>;
