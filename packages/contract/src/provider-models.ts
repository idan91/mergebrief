// The models a provider lists, as an Operator picks one: read from the rows
// the worker stored at its last check of the provider's key. The api never
// asks the provider itself.
import type { ProviderConnectionType, ModelLifecycle } from "types/connections";

/** What `list-provider-models` takes in its query string. */
export const ProviderModelsQueryKeys = {
  /** The typed text. Absent or blank answers the list as it opens. */
  TEXT: "q",
  OFFSET: "offset",
  LIMIT: "limit",
} as const;

export const ProviderModelsBounds = {
  /** How long the typed text may be, counted after trimming. */
  TEXT_MAX_LENGTH: 100,
  LIMIT_MIN: 1,
  LIMIT_MAX: 50,
  LIMIT_DEFAULT: 10,
} as const;

export interface ProviderModelView {
  /** The id a generation names the model by. */
  readonly id: string;
  /** The provider's name for it. Absent where the provider gives none. */
  readonly displayName?: string;
  /** ISO 8601. Absent where the provider does not say. */
  readonly releasedAt?: string;
  /** ISO 8601: when the provider plans to stop serving it. Absent while it plans no end. */
  readonly retiresAt?: string;
  /** Absent where the provider does not say. */
  readonly lifecycle?: ModelLifecycle;
  /** Whether it sits in the group the list opens on. Always false in an answer to typed text, which has no groups. */
  readonly isLead: boolean;
}

/** What `list-provider-models` answers: one page of a provider's stored models. */
export interface ProviderModelsView {
  readonly provider: ProviderConnectionType;
  /** ISO 8601: when the stored list was last read from the provider. Null while none was. */
  readonly refreshedAt: string | null;
  /** Whether the instance holds a list for the provider at all, whatever the typed text matched. */
  readonly hasList: boolean;
  /** How many stored models the typed text matched; every stored model when there is none. */
  readonly total: number;
  /** This page. With no text: the lead group, then the rest, each in the provider's order. With text: best match first. */
  readonly items: readonly ProviderModelView[];
  /** The `offset` of the next page. Null on the last one. */
  readonly nextOffset: number | null;
}
