import type { ModelLifecycle, ProviderConnectionType } from "types/connections";
import type { ConnectionRef } from "../connections/types";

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

/** A provider's Connection row, whose check read the list it stores. */
export interface ProviderConnectionRef extends ConnectionRef {
  readonly type: ProviderConnectionType;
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
   * Put the list a check of `checked` read in place of its provider's, and
   * answer how many were stored. An empty list stores nothing, so it never
   * wipes a list an Operator picks from, and so does a row whose verdict did
   * not land (`pending`, `retired` or deleted), read under the type's lock.
   */
  replace(
    checked: ProviderConnectionRef,
    models: readonly ProviderModelInput[],
  ): Promise<number>;
  /**
   * Delete the provider's stored list after a check passed on a host serving
   * none, whose own model ids that list would refuse. Guarded as `replace`.
   */
  clear(checked: ProviderConnectionRef): Promise<void>;
  list(provider: ProviderConnectionType): Promise<ProviderModelListing>;
}
