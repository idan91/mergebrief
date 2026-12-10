// The two `allowed` lists an Operator edits: the people and the accounts
// that may use the Instance besides its Operators. What each read answers and
// what each save sends. Every id is a decimal string, a GitHub id included.

export const AllowedListBounds = {
  MAX_ENTRIES: 1000,
} as const;

/**
 * A GitHub login as the lookup takes it. Wider than GitHub's own rule, which
 * a managed account's underscore already breaks; GitHub answers the rest.
 */
export const ALLOWED_LOGIN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

/** A GitHub id or a revision on the wire: decimal digits, no sign, no leading zero. */
export const ALLOWED_ID_PATTERN = /^[1-9]\d{0,18}$/;

export const AllowedListQueryKeys = {
  /** `find-allowed-person`: the exact login to look up. */
  LOGIN: "login",
  /** A removal: the revision of the reading the Operator removed from. */
  READ_REVISION: "readRevision",
} as const;

export interface AllowedEntryView {
  /** The entry's own id; a removal names it. */
  readonly id: string;
  /** The GitHub user or account id the entry allows. */
  readonly githubId: string;
  /**
   * The login GitHub showed when an Operator added the entry. Absent for an
   * entry copied from the config file. Never looked up again, so a rename
   * leaves it stale; the id is what counts.
   */
  readonly login?: string;
}

export interface AllowedListsView {
  /** The revision of this reading; a save sends it back as `readRevision`. */
  readonly revision: string;
  readonly users: readonly AllowedEntryView[];
  readonly accounts: readonly AllowedEntryView[];
}

/** What `find-allowed-person` answers: the person at the login, for the Operator to confirm. */
export interface AllowedPersonView {
  readonly githubId: string;
  readonly login: string;
  /** Absent when the person set no display name. */
  readonly name?: string;
  readonly avatarUrl: string;
}

/** A user or organization the GitHub App is installed on. */
export interface AllowedAccountCandidateView {
  readonly githubId: string;
  readonly login: string;
  readonly avatarUrl?: string;
}

/** What `list-allowed-account-candidates` answers: every account the App is installed on, listed or not. */
export interface AllowedAccountCandidatesView {
  readonly accounts: readonly AllowedAccountCandidateView[];
}

/**
 * `add-allowed-person`. The server looks the login up again and stores the
 * id only when it is still `githubId`, the person the Operator confirmed.
 */
export interface AddAllowedPersonBody {
  readonly login: string;
  readonly githubId: string;
  readonly readRevision: string;
}

/** `add-allowed-account`. The id must be an account the App is installed on. */
export interface AddAllowedAccountBody {
  readonly githubId: string;
  readonly readRevision: string;
}

export interface AllowedEntryAddedResponse {
  readonly revision: string;
  readonly entry: AllowedEntryView;
}

export interface AllowedEntryRemovedResponse {
  readonly revision: string;
}
