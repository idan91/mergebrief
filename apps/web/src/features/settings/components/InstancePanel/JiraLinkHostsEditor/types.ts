import type { HostDraft } from "../HostList/types";

/** The list's controls: one row per host as typed. */
export type LinkHostsDraft = readonly HostDraft[];

/** Why a draft cannot be saved, each said under the list. */
export interface LinkHostsProblems {
  /** The rows whose text is no host name. */
  readonly badHostIds: ReadonlySet<string>;
  /** The rows that name a host on atlassian.net, which is the site itself. */
  readonly atlassianHostIds: ReadonlySet<string>;
  /** The list holds more hosts than a Jira site takes. */
  readonly tooManyHosts: boolean;
}

/** A draft as the server's own rule reads it: the list it would save, or why it cannot. */
export type CheckedLinkHosts =
  | { readonly ok: true; readonly value: readonly string[] }
  | { readonly ok: false; readonly problems: LinkHostsProblems };
