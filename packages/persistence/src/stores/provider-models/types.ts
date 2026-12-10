import type { ConnectionType, ModelLifecycle } from "types/connections";

/** One stored model, as its provider described it at the last refresh. */
export interface StoredModel {
  readonly id: string;
  readonly displayName?: string | undefined;
  readonly releasedAt?: Date | undefined;
  readonly retiresAt?: Date | undefined;
  /** The provider's own word for the model's family. */
  readonly line?: string | undefined;
  readonly lifecycle?: ModelLifecycle | undefined;
  /** Its place in the provider's stored order, from 0. */
  readonly rank: number;
  /** Whether it sits in the group the list opens on. */
  readonly isLead: boolean;
}

/** A model to store. The writer decides the order and the lead group. */
export type ProviderModelInput = StoredModel;

export interface ProviderModelListing {
  /** When the provider's list was last stored; absent while none was. */
  readonly refreshedAt: Date | undefined;
  /** Every stored model, in rank order. */
  readonly models: readonly StoredModel[];
}

export interface ProviderModelStore {
  /**
   * Put `models` in place of the provider's stored list, in one transaction,
   * and answer how many were stored. A list with no model in it stores
   * nothing and leaves the stored list as it is: a provider that answered
   * nothing storable must not wipe a list an Operator picks from.
   */
  replace(
    provider: ConnectionType,
    models: readonly ProviderModelInput[],
  ): Promise<number>;
  /** The provider's stored list, whole. */
  list(provider: ConnectionType): Promise<ProviderModelListing>;
}
