import { InstanceConfigKeys, SettingsPassphraseLimits } from "types";

import { removeAllowedAccount, removeAllowedPerson } from "../../../writes";
import type {
  AllowedListKey,
  EntryRemover,
  ListCopy,
  ListNotice,
} from "./types";

export const LIST_CHANGED: ListNotice = {
  key: "instance.allowed.problem.changed",
};
export const NOT_OPERATOR: ListNotice = {
  key: "instance.allowed.problem.notOperator",
};
export const SIGNED_OUT: ListNotice = {
  key: "instance.allowed.problem.signedOut",
};
export const GITHUB_UNAVAILABLE: ListNotice = {
  key: "instance.allowed.problem.githubUnavailable",
};
export const PASSPHRASE_LOCKED: ListNotice = {
  key: "instance.allowed.problem.passphraseLocked",
  values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
};
export const SAVE_UNCONFIRMED: ListNotice = {
  key: "instance.allowed.problem.unconfirmed",
};

export const LIST_COPY: Readonly<Record<AllowedListKey, ListCopy>> = {
  [InstanceConfigKeys.ALLOWED_USERS]: {
    entryId: "instance.people.entryId",
    removeSummary: "instance.people.removeSummary",
    removed: "instance.people.removed",
    listFull: "instance.people.problem.listFull",
    missingOnAdd: "instance.people.problem.moved",
    removalTitle: "instance.removal.person.title",
    removalBody: "instance.removal.person.body",
    removalConfirm: "instance.removal.person.confirm",
  },
  [InstanceConfigKeys.ALLOWED_ACCOUNTS]: {
    entryId: "instance.accounts.entryId",
    removeSummary: "instance.accounts.removeSummary",
    removed: "instance.accounts.removed",
    listFull: "instance.accounts.problem.listFull",
    missingOnAdd: "instance.accounts.problem.notCandidate",
    removalTitle: "instance.removal.account.title",
    removalBody: "instance.removal.account.body",
    removalConfirm: "instance.removal.account.confirm",
  },
};

/** The save that takes an entry off each list. */
export const ENTRY_REMOVERS: Readonly<Record<AllowedListKey, EntryRemover>> = {
  [InstanceConfigKeys.ALLOWED_USERS]: removeAllowedPerson,
  [InstanceConfigKeys.ALLOWED_ACCOUNTS]: removeAllowedAccount,
};
