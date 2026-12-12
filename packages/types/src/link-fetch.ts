import type { ValueOf } from "./utils";

/** Which links the generic link fetcher may read: any public one, none, or the listed hosts. */
export const LinkFetchModes = {
  PUBLIC: "public",
  OFF: "off",
  ALLOWLIST: "allowlist",
} as const;
export type LinkFetchMode = ValueOf<typeof LinkFetchModes>;

/** What a link fetching host is: an exact lowercase host name, no scheme, port, path or wildcard. The file's schema and the page both check a host with it. */
export const LinkFetchHostRules = {
  /** The longest host name DNS allows, so no host outgrows the stored entry key. */
  MAX_LENGTH: 253,
  PATTERN: /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/,
} as const;

/** What the generic link fetcher may read; `hosts` is non-empty only under the allowlist. */
export interface LinkFetchPolicy {
  readonly mode: LinkFetchMode;
  /** Exact lowercase hostnames, matched against the link's own host. */
  readonly hosts: readonly string[];
  /** Characters of linked text one prompt carries, across every fetched link. */
  readonly maxTotalChars: number;
}
