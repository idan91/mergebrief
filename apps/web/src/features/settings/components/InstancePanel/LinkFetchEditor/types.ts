import type { LinkFetchMode, LinkFetchPolicy } from "types";

/** One host row as typed. The id keeps the row, and focus, through edits. */
export interface HostDraft {
  readonly id: string;
  readonly text: string;
}

/** What the form's controls hold. The host rows stay typed while another mode is chosen. */
export interface LinkFetchDraft {
  readonly mode: LinkFetchMode;
  readonly hosts: readonly HostDraft[];
  /** The character budget as typed. */
  readonly budget: string;
}

/** Why a draft cannot be saved, each said where it applies. */
export interface LinkFetchProblems {
  /** The rows whose text is no exact lowercase host name. */
  readonly badHostIds: ReadonlySet<string>;
  /** The allowlist holds no host. */
  readonly noHost: boolean;
  /** The allowlist holds more hosts than one save carries. */
  readonly tooManyHosts: boolean;
  readonly badBudget: boolean;
}

/** A draft as the server's own rule reads it: the form it would save, or why it cannot. */
export type CheckedLinkFetch =
  | { readonly ok: true; readonly value: LinkFetchPolicy }
  | { readonly ok: false; readonly problems: LinkFetchProblems };
