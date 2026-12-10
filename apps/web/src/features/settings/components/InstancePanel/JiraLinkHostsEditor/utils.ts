import type { TFunction } from "i18next";
import {
  ConfigValueTypes,
  InstanceConfigKeys,
  JiraLinkHostLimits,
  LinkFetchHostRules,
} from "types";

import type { InstanceConfigEntry } from "../../../types";
import { SAVED_HOST_ID_PREFIX } from "../HostList/consts";
import { CLEAN_ROW } from "../value-save/consts";
import {
  RowOutcomeKinds,
  type RowState,
  type SavedValue,
  type ValueEdit,
  type ValueReading,
} from "../value-save/types";
import { ATLASSIAN_HOST_PATTERN, LINK_HOST_PATTERN } from "./consts";
import type {
  CheckedLinkHosts,
  LinkHostsDraft,
  LinkHostsProblems,
} from "./types";

type LinkHostsEdit = ValueEdit<LinkHostsDraft, readonly string[]>;
type LinkHostsRow = RowState<LinkHostsDraft, readonly string[]>;

/** The list the config read holds; absent when the read sends no such key or holds what this bundle cannot read. No value is an empty list. */
export function readJiraLinkHosts(
  keys: readonly InstanceConfigEntry[],
): SavedValue<readonly string[]> | undefined {
  const entry = keys.find(
    (item) => item.key === InstanceConfigKeys.JIRA_LINK_HOSTS,
  );
  if (entry === undefined) {
    return undefined;
  }
  if (entry.value === undefined) {
    return { value: [] };
  }
  return entry.value.type === ConfigValueTypes.LIST
    ? { value: entry.value.items }
    : undefined;
}

/** The read's keys with the saved list written in, as the read would answer it: no value for an empty list. */
export function writeJiraLinkHosts(
  keys: readonly InstanceConfigEntry[],
  hosts: readonly string[],
): readonly InstanceConfigEntry[] {
  return keys.map((entry) => {
    if (entry.key !== InstanceConfigKeys.JIRA_LINK_HOSTS) {
      return entry;
    }
    const { value: _replaced, ...kept } = entry;
    return hosts.length === 0
      ? kept
      : { ...kept, value: { type: ConfigValueTypes.LIST, items: hosts } };
  });
}

/** Whether two lists name the same hosts: the list is a set, so its order is no change. */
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

export function toLinkHostsDraft(hosts: readonly string[]): LinkHostsDraft {
  // A stored host is listed once, so its text names its row.
  return hosts.map((host) => ({
    id: `${SAVED_HOST_ID_PREFIX}${host}`,
    text: host,
  }));
}

function isHostName(host: string): boolean {
  return (
    host.length <= LinkFetchHostRules.MAX_LENGTH && LINK_HOST_PATTERN.test(host)
  );
}

/**
 * The list a draft would save, as the server's own rule reads it: each host
 * trimmed, lowercased and listed once in typed order, blank rows left out,
 * or each reason it cannot be saved.
 */
export function checkLinkHostsDraft(draft: LinkHostsDraft): CheckedLinkHosts {
  const hosts = new Set<string>();
  const badHostIds = new Set<string>();
  const atlassianHostIds = new Set<string>();
  for (const row of draft) {
    const host = row.text.trim().toLowerCase();
    if (host === "") {
      continue;
    }
    if (!isHostName(host)) {
      badHostIds.add(row.id);
    } else if (ATLASSIAN_HOST_PATTERN.test(host)) {
      atlassianHostIds.add(row.id);
    } else {
      hosts.add(host);
    }
  }
  const problems: LinkHostsProblems = {
    badHostIds,
    atlassianHostIds,
    tooManyHosts: hosts.size > JiraLinkHostLimits.MAX_HOSTS,
  };
  const blocked =
    badHostIds.size > 0 || atlassianHostIds.size > 0 || problems.tooManyHosts;
  return blocked ? { ok: false, problems } : { ok: true, value: [...hosts] };
}

/** The rows a field marks invalid: no host name, or the site's own domain. */
export function listRefusedHostIds(
  problems: LinkHostsProblems | undefined,
): ReadonlySet<string> {
  if (problems === undefined) {
    return new Set();
  }
  return new Set([...problems.badHostIds, ...problems.atlassianHostIds]);
}

/** Why the list cannot be saved, one reason at a time; absent when it can. */
export function describeLinkHostsProblem(
  t: TFunction,
  problems: LinkHostsProblems | undefined,
): string | undefined {
  if (problems === undefined) {
    return undefined;
  }
  if (problems.badHostIds.size > 0) {
    return t("instance.jiraLinkHosts.problem.badHost");
  }
  if (problems.atlassianHostIds.size > 0) {
    return t("instance.jiraLinkHosts.problem.atlassianHost");
  }
  return problems.tooManyHosts
    ? t("instance.jiraLinkHosts.problem.tooManyHosts", {
        max: JiraLinkHostLimits.MAX_HOSTS,
      })
    : undefined;
}

/** A list in words, for the line that names a change. */
export function describeLinkHosts(
  t: TFunction,
  hosts: readonly string[],
): string {
  return t("instance.jiraLinkHosts.describe", { count: hosts.length });
}

// The row-state steps below follow value-save's, comparing two lists as
// `isSameHosts` does instead of by identity.

/** Whether the draft would change the list its edit started from; a draft that cannot be saved counts. */
export function isDirtyLinkHostsEdit(edit: LinkHostsEdit): boolean {
  const checked = checkLinkHostsDraft(edit.draft);
  return !checked.ok || !isSameHosts(checked.value, edit.base.value);
}

/** The edit that still stands against the latest read: a draft that changes nothing stands only while the read holds the list it began on. */
export function pickLiveLinkHostsEdit(
  edit: LinkHostsEdit | undefined,
  read: ValueReading<readonly string[]>,
): LinkHostsEdit | undefined {
  if (edit === undefined) {
    return undefined;
  }
  const unmoved = isSameHosts(read.value, edit.base.value);
  return unmoved || isDirtyLinkHostsEdit(edit) ? edit : undefined;
}

/** A save refused as stale, once the config is read again: the draft moves onto the fresh list, and a draft it already holds is clean. */
export function markLinkHostsStale(
  state: LinkHostsRow,
  fresh: ValueReading<readonly string[]>,
): LinkHostsRow {
  if (state.edit === undefined) {
    return state;
  }
  const rebased = { draft: state.edit.draft, base: fresh };
  if (!isDirtyLinkHostsEdit(rebased)) {
    return CLEAN_ROW;
  }
  return {
    edit: rebased,
    outcome: { kind: RowOutcomeKinds.STALE, theirs: fresh.value },
  };
}
