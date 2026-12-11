import type { GeneratorChoice } from "contract";
import type { TranslationKey } from "i18n";
import type { Effort, Provider, ValueOf } from "types";

import type { IconName } from "@web/components/Icon/types";

/** The choice the stored generator row holds; absent while the row cannot be read, so the form offers the choice again. */
export type StoredChoice = GeneratorChoice | undefined;

/** What the form's three controls hold. No provider until one is picked over an unreadable row; an empty model leaves the provider's default; an absent effort runs as the worker's default. */
export interface GeneratorDraft {
  readonly provider: Provider | undefined;
  readonly model: string;
  readonly effort: Effort | undefined;
}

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

/** The model list's time as read: `refreshedAt` is null while the list was never refreshed. */
export interface ModelListTime {
  readonly refreshedAt: string | null;
}
