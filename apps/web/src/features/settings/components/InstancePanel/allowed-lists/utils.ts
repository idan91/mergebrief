import {
  AllowedListBounds,
  type AllowedEntryAddedResponse,
  type AllowedEntryView,
  type AllowedListsView,
} from "contract";
import type { TFunction } from "i18next";
import { HttpStatuses, InstanceConfigKeys } from "types";

import { ApiError, ApiErrorCodes, isSignInRequired } from "@web/data/apiFetch";
import {
  GITHUB_UNAVAILABLE,
  LIST_CHANGED,
  LIST_COPY,
  NOT_OPERATOR,
  PASSPHRASE_LOCKED,
  SAVE_UNCONFIRMED,
  SIGNED_OUT,
} from "./consts";
import type { AllowedListKey, EntryRow, ListNotice } from "./types";

/** The entries of the list `listKey` names. */
export function readListEntries(
  lists: AllowedListsView,
  listKey: AllowedListKey,
): readonly AllowedEntryView[] {
  return listKey === InstanceConfigKeys.ALLOWED_USERS
    ? lists.users
    : lists.accounts;
}

function withEntries(
  lists: AllowedListsView,
  listKey: AllowedListKey,
  entries: readonly AllowedEntryView[],
  revision: string,
): AllowedListsView {
  if (listKey === InstanceConfigKeys.ALLOWED_USERS) {
    return { ...lists, revision, users: entries };
  }
  return { ...lists, revision, accounts: entries };
}

/** The lists as a saved add leaves them, at the revision the save answered; a read that already holds the entry stands. */
export function withEntryAdded(
  lists: AllowedListsView,
  listKey: AllowedListKey,
  answer: AllowedEntryAddedResponse,
): AllowedListsView {
  const entries = readListEntries(lists, listKey);
  const listed = entries.some((entry) => entry.id === answer.entry.id);
  if (listed) {
    return lists;
  }
  const added = [...entries, answer.entry];
  return withEntries(lists, listKey, added, answer.revision);
}

/** The lists as a saved removal leaves them, at the revision the save answered. */
export function withEntryRemoved(
  lists: AllowedListsView,
  listKey: AllowedListKey,
  entryId: string,
  revision: string,
): AllowedListsView {
  const entries = readListEntries(lists, listKey).filter(
    (entry) => entry.id !== entryId,
  );
  return withEntries(lists, listKey, entries, revision);
}

function describeFullList(listKey: AllowedListKey): ListNotice {
  return {
    key: LIST_COPY[listKey].listFull,
    values: { max: AllowedListBounds.MAX_ENTRIES },
  };
}

function describeListed(login: string): ListNotice {
  return { key: "instance.allowed.problem.alreadyListed", values: { login } };
}

/** What an add would store: the GitHub id, and the login it is said by. */
export interface PickedEntry {
  readonly githubId: string;
  readonly login: string;
}

/**
 * Why the list as read cannot take an add, mirroring the save's own
 * refusals: it is full, or it already holds the picked id.
 */
export function findListBlock(
  listKey: AllowedListKey,
  entries: readonly AllowedEntryView[],
  picked?: PickedEntry,
): ListNotice | undefined {
  if (entries.length >= AllowedListBounds.MAX_ENTRIES) {
    return describeFullList(listKey);
  }
  const listed =
    picked !== undefined &&
    entries.some((entry) => entry.githubId === picked.githubId);
  return listed ? describeListed(picked.login) : undefined;
}

export interface RefusedSave {
  readonly listKey: AllowedListKey;
  /** The entry in words: the login of an add, the row's name of a removal. */
  readonly name: string;
  readonly removal?: boolean;
}

function explainMissing(save: RefusedSave): ListNotice {
  if (save.removal === true) {
    return {
      key: "instance.allowed.problem.alreadyRemoved",
      values: { name: save.name },
    };
  }
  return {
    key: LIST_COPY[save.listKey].missingOnAdd,
    values: { login: save.name },
  };
}

/** Why a save was refused, or that nobody can tell whether it landed. A sign-in too old, or a passphrase missing or wrong, never reaches here. */
export function explainSaveFailure(
  error: unknown,
  save: RefusedSave,
): ListNotice {
  if (!(error instanceof ApiError)) {
    return SAVE_UNCONFIRMED;
  }
  if (isSignInRequired(error.code)) {
    return SIGNED_OUT;
  }
  switch (error.code) {
    case ApiErrorCodes.SETTING_CHANGED_SINCE_READ: {
      return LIST_CHANGED;
    }
    case ApiErrorCodes.SETTING_ENTRY_EXISTS: {
      return describeListed(save.name);
    }
    case ApiErrorCodes.SETTING_LIST_FULL: {
      return describeFullList(save.listKey);
    }
    case ApiErrorCodes.OPERATOR_ONLY:
    case ApiErrorCodes.HUMAN_ONLY: {
      return NOT_OPERATOR;
    }
    case ApiErrorCodes.GITHUB_UNAVAILABLE: {
      return GITHUB_UNAVAILABLE;
    }
    case ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED: {
      return PASSPHRASE_LOCKED;
    }
    default: {
      return error.status === HttpStatuses.NOT_FOUND
        ? explainMissing(save)
        : SAVE_UNCONFIRMED;
    }
  }
}

/** The row whose Remove takes focus once `entryId` is gone: the next, else the one before; none sends focus past the list. */
export function pickFocusAfterRemoval(
  entries: readonly AllowedEntryView[],
  entryId: string,
): string | undefined {
  const index = entries.findIndex((entry) => entry.id === entryId);
  if (index === -1) {
    return undefined;
  }
  const neighbour = entries[index + 1] ?? entries[index - 1];
  return neighbour?.id;
}

/** An entry by the login it was added by, or by its id for one copied from the config file. */
export function nameEntry(
  t: TFunction,
  listKey: AllowedListKey,
  entry: AllowedEntryView,
): string {
  return entry.login ?? t(LIST_COPY[listKey].entryId, { id: entry.githubId });
}

/** Each entry as its row says it; `removingId` names the one whose removal is on the wire. */
export function listEntryRows(
  t: TFunction,
  listKey: AllowedListKey,
  entries: readonly AllowedEntryView[],
  removingId: string | undefined,
): readonly EntryRow[] {
  return entries.map((entry) => ({
    id: entry.id,
    name: nameEntry(t, listKey, entry),
    detail:
      entry.login === undefined
        ? t("instance.allowed.fromFile")
        : t(LIST_COPY[listKey].entryId, { id: entry.githubId }),
    removing: entry.id === removingId,
  }));
}
