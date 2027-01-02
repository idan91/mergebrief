import { SAVED_HOST_ID_PREFIX } from "./consts";
import type { HostDraft } from "./types";

/** Whether two lists name the same hosts: a list is a set, so its order is no change. */
export function isSameHosts(
  one: readonly string[],
  other: readonly string[],
): boolean {
  const hosts = new Set(one);
  const otherHosts = new Set(other);
  return (
    hosts.size === otherHosts.size &&
    [...hosts].every((host) => otherHosts.has(host))
  );
}

/** One row per stored host; a host is stored once, so its text names its row. */
export function toHostRows(hosts: readonly string[]): readonly HostDraft[] {
  return hosts.map((host) => ({
    id: `${SAVED_HOST_ID_PREFIX}${host}`,
    text: host,
  }));
}
