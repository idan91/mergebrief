import type { AllowedEntryRemovedResponse } from "contract";
import type { TranslationKey } from "i18n";
import type { InstanceConfigKeys } from "types";

import type { AllowedEntryRemoval } from "../../../types";

/** The `allowed` list a block edits, named by the config key it is stored under. */
export type AllowedListKey =
  | typeof InstanceConfigKeys.ALLOWED_USERS
  | typeof InstanceConfigKeys.ALLOWED_ACCOUNTS;

/** One line of catalog copy and what fills it. */
export interface ListNotice {
  readonly key: TranslationKey;
  readonly values?: Readonly<Record<string, string | number>>;
}

/** The copy that differs between the two lists; the rest is shared. */
export interface ListCopy {
  /** An entry's GitHub id in words. */
  readonly entryId: TranslationKey;
  readonly removeSummary: TranslationKey;
  readonly removed: TranslationKey;
  readonly listFull: TranslationKey;
  /** An add the server answers 404: what was picked is no longer there to add. */
  readonly missingOnAdd: TranslationKey;
  /** The removal's confirmation: its title and body take the entry's name. */
  readonly removalTitle: TranslationKey;
  readonly removalBody: TranslationKey;
  readonly removalConfirm: TranslationKey;
}

export type EntryRemover = (
  removal: AllowedEntryRemoval,
) => Promise<AllowedEntryRemovedResponse>;

export const SentChangeKinds = {
  ADD: "add",
  REMOVE: "remove",
} as const;

/** The change a block has on the wire, so the right control says it is saving. */
export type SentChange =
  | { readonly kind: typeof SentChangeKinds.ADD; readonly githubId: string }
  | { readonly kind: typeof SentChangeKinds.REMOVE; readonly entryId: string };

/** One listed entry as a row says it. */
export interface EntryRow {
  readonly id: string;
  /** The login an Operator added it by, or its GitHub id in words. */
  readonly name: string;
  readonly detail: string;
  readonly removing: boolean;
}

/** Whatever focus can land on: a control, or a field's handle. */
export interface FocusTarget {
  focus: () => void;
}
