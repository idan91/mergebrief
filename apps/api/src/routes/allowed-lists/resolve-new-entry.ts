// What an add checks before it saves: the list has room, and GitHub still
// says the id is who the Operator picked. The save itself refuses a stale
// reading, so a list that filled after this check cannot take the entry.
import { AllowedListBounds } from "contract";
import type { ReviewerGitHub } from "github";
import type { InstanceSettingsStore } from "persistence";
import type { Result } from "types/utils";
import { toAllowedEntryKey } from "../../instance-settings/logic/allowed-lists";
import { LIST_KEY_BY_KIND } from "./consts";
import { lookUpPerson } from "./find-allowed-person";
import { readInstalledAccounts } from "./list-account-candidates";
import { toEntryValue } from "./logic/entry-views";
import {
  AllowedListFailureCodes,
  AllowedListKinds,
  type AllowedListFailure,
  type AllowedListKind,
  type AppInstallationAccountsReader,
  type NewAllowedEntry,
} from "./types";

type SettingsRead = Pick<InstanceSettingsStore, "read">;

const NOT_FOUND = {
  ok: false,
  error: { code: AllowedListFailureCodes.NOT_FOUND },
} as const;

async function isListFull(
  store: SettingsRead,
  kind: AllowedListKind,
): Promise<boolean> {
  const reading = await store.read();
  const entries = reading.entries.get(LIST_KEY_BY_KIND[kind]) ?? [];
  return entries.length >= AllowedListBounds.MAX_ENTRIES;
}

function shapeEntry(githubId: bigint, login: string): NewAllowedEntry {
  return {
    entryKey: toAllowedEntryKey(githubId),
    value: toEntryValue(login),
    login,
  };
}

export interface PersonEntryInput {
  readonly login: string;
  /** The id the Operator confirmed. */
  readonly githubId: bigint;
}

export interface PersonEntryDeps {
  readonly store: SettingsRead;
  readonly github: Pick<ReviewerGitHub, "fetchPersonByLogin">;
}

/**
 * The entry for the person at `login`, looked up again now. A login that has
 * since passed to another account names nobody: the Operator confirmed
 * `githubId`, and nothing else is stored.
 */
export async function resolvePersonEntry(
  deps: PersonEntryDeps,
  input: PersonEntryInput,
): Promise<Result<NewAllowedEntry, AllowedListFailure>> {
  if (await isListFull(deps.store, AllowedListKinds.USERS)) {
    return { ok: false, error: { code: AllowedListFailureCodes.LIST_FULL } };
  }
  const person = await lookUpPerson(deps.github, input.login);
  if (!person.ok) {
    return person;
  }
  if (person.value.id !== input.githubId) {
    return NOT_FOUND;
  }
  return { ok: true, value: shapeEntry(person.value.id, person.value.login) };
}

export interface AccountEntryDeps {
  readonly store: SettingsRead;
  readonly listAppInstallationAccounts: AppInstallationAccountsReader;
}

/** The entry for an account the App is installed on now; any other id names nothing. */
export async function resolveAccountEntry(
  deps: AccountEntryDeps,
  githubId: bigint,
): Promise<Result<NewAllowedEntry, AllowedListFailure>> {
  if (await isListFull(deps.store, AllowedListKinds.ACCOUNTS)) {
    return { ok: false, error: { code: AllowedListFailureCodes.LIST_FULL } };
  }
  const installed = await readInstalledAccounts(
    deps.listAppInstallationAccounts,
  );
  if (!installed.ok) {
    return installed;
  }
  const account = installed.value.find(
    (candidate) => candidate.id === githubId,
  );
  if (account === undefined) {
    return NOT_FOUND;
  }
  return { ok: true, value: shapeEntry(account.id, account.login) };
}
