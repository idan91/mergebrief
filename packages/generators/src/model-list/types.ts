import type { ProviderConnectionType, ModelLifecycle } from "types/connections";
import type { ValueOf } from "types/utils";

/** Why a provider's model list could not be read. */
export const ModelListFailureKinds = {
  /** The provider refused the key (401 or 403). */
  KEY_REFUSED: "key-refused",
  /** No answer, a 408, a 429 or a 5xx: the same call may pass later. */
  UNREACHABLE: "unreachable",
  /** The provider refused the request, answered a redirect, or answered a list nothing here reads. No retry clears it. */
  REFUSED: "refused",
  /** The host answered its list with 404 or 405: it serves no model list, as a gateway may not. The key is not proved either way. */
  NO_MODEL_LIST: "no-model-list",
} as const;
export type ModelListFailureKind = ValueOf<typeof ModelListFailureKinds>;

export interface ModelListFailure {
  readonly kind: ModelListFailureKind;
  /** The provider's own words, redacted and cut. Never the key. */
  readonly message: string;
}

/** What a provider says of a model beyond its id; each fact is absent where the provider does not say. */
export interface ProviderModelFacts {
  /** The provider's name for it. */
  readonly displayName?: string | undefined;
  /** When it was released, ISO 8601. */
  readonly releasedAt?: string | undefined;
  /** When the provider plans to stop serving it, ISO 8601. */
  readonly retiresAt?: string | undefined;
  /** The family the provider files it under, in the provider's own word. */
  readonly line?: string | undefined;
  readonly lifecycle?: ModelLifecycle | undefined;
}

/** One model a key can use, as its provider lists it. */
export interface ProviderModel extends ProviderModelFacts {
  readonly id: string;
  /** Whether the provider says it answers a schema; absent where the list does not say. */
  readonly supportsStructuredOutput?: boolean | undefined;
}

/** One model as the instance stores it for an Operator to pick from. */
export interface StoredProviderModel extends ProviderModelFacts {
  readonly id: string;
  /** Its place in the provider's stored order, from 0. */
  readonly rank: number;
  /** Whether it sits in the group the list opens on. */
  readonly isLead: boolean;
}

export interface ListProviderModelsOptions {
  readonly type: ProviderConnectionType;
  readonly apiKey: string;
  /** The host root the key is sent to, as the adapter takes it. */
  readonly baseUrl: string;
  /** A model id to look for. Missing from the list, it is asked for by id where the provider has that call. */
  readonly model?: string | undefined;
  /** Injected for fetch-level test fixtures. */
  readonly fetch?: typeof globalThis.fetch | undefined;
  /** Injected so tests skip the SDK's retry backoff; absent keeps its default. */
  readonly maxRetries?: number | undefined;
  /** How long one call may take; absent is `MODEL_LIST_TIMEOUT_MS`. */
  readonly timeoutMs?: number | undefined;
}

export interface ProviderModelList {
  /** Every model the key lists, up to the page cap. */
  readonly models: readonly ProviderModel[];
  /** Whether the key can use the model asked for; absent when none was. */
  readonly modelFound?: boolean;
}

/** One provider's list and lookup calls, on a client pinned to its host. */
export interface ModelSource {
  list(): Promise<ProviderModel[]>;
  /** Whether the provider answers `model` by id; absent where it has no such call. */
  readonly retrieve?: (model: string) => Promise<boolean>;
  /** The provider's error as the shared taxonomy names it; an unrecognized one comes back unchanged. */
  classify(error: unknown): unknown;
}
