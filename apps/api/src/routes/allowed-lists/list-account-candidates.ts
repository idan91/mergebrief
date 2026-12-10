import type {
  AllowedAccountCandidateView,
  AllowedAccountCandidatesView,
} from "contract";
import type { AppInstallationAccount } from "github";
import type { Result } from "types/utils";
import {
  AllowedListFailureCodes,
  type AllowedListFailure,
  type AppInstallationAccountsReader,
} from "./types";

/** Every account the App is installed on, or why GitHub did not say. */
export async function readInstalledAccounts(
  listAppInstallationAccounts: AppInstallationAccountsReader,
): Promise<Result<AppInstallationAccount[], AllowedListFailure>> {
  const listed = await listAppInstallationAccounts();
  if (!listed.ok) {
    return {
      ok: false,
      error: {
        code: AllowedListFailureCodes.APP_READ_DENIED,
        error: listed.error,
      },
    };
  }
  return listed;
}

function toCandidateView(
  account: AppInstallationAccount,
): AllowedAccountCandidateView {
  const githubId = String(account.id);
  if (account.avatarUrl === undefined) {
    return { githubId, login: account.login };
  }
  return { githubId, login: account.login, avatarUrl: account.avatarUrl };
}

/** The accounts an Operator may add: the ones the App is installed on. */
export async function listAccountCandidates(
  listAppInstallationAccounts: AppInstallationAccountsReader,
): Promise<Result<AllowedAccountCandidatesView, AllowedListFailure>> {
  const installed = await readInstalledAccounts(listAppInstallationAccounts);
  if (!installed.ok) {
    return installed;
  }
  return {
    ok: true,
    value: { accounts: installed.value.map(toCandidateView) },
  };
}
