import { LinkFetchBounds, type LinkFetchForm } from "contract";
import type { TFunction } from "i18next";
import {
  ConfigValueTypes,
  InstanceConfigKeys,
  LinkFetchHostRules,
  LinkFetchModes,
  type LinkFetchMode,
  type LinkFetchPolicy,
} from "types";

import type { ConfigValue, InstanceConfigEntry } from "../../../types";
import {
  ChangeMarks,
  type ReadBack,
  type ReadBackLine,
} from "../setting-save/types";
import { CLEAN_ROW } from "../value-save/consts";
import {
  RowOutcomeKinds,
  type ParsedDraft,
  type RowState,
  type SavedValue,
  type ValueEdit,
  type ValueReading,
} from "../value-save/types";
import { SAVED_HOST_ID_PREFIX } from "../HostList/consts";
import type { HostDraft } from "../HostList/types";
import type {
  CheckedLinkFetch,
  LinkFetchDraft,
  LinkFetchProblems,
} from "./types";

const WHOLE_NUMBER = /^\d+$/;
const MODES: ReadonlySet<string> = new Set(Object.values(LinkFetchModes));

function isLinkFetchMode(value: unknown): value is LinkFetchMode {
  return typeof value === "string" && MODES.has(value);
}

function findValue(
  keys: readonly InstanceConfigEntry[],
  key: string,
): { readonly value: ConfigValue | undefined } | undefined {
  const entry = keys.find((item) => item.key === key);
  return entry === undefined ? undefined : { value: entry.value };
}

function readHosts(found: {
  readonly value: ConfigValue | undefined;
}): readonly string[] | undefined {
  if (found.value === undefined) {
    return [];
  }
  return found.value.type === ConfigValueTypes.LIST
    ? found.value.items
    : undefined;
}

/** The form the config read holds across its three keys; absent when a key is missing or holds what this bundle cannot read. No hosts value is an empty list. */
export function readLinkFetchValue(
  keys: readonly InstanceConfigEntry[],
): SavedValue<LinkFetchPolicy> | undefined {
  const mode = findValue(keys, InstanceConfigKeys.LINK_FETCH_MODE)?.value;
  const hostsFound = findValue(keys, InstanceConfigKeys.LINK_FETCH_HOSTS);
  const budget = findValue(
    keys,
    InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
  )?.value;
  const hosts = hostsFound === undefined ? undefined : readHosts(hostsFound);
  if (
    mode?.type !== ConfigValueTypes.SCALAR ||
    !isLinkFetchMode(mode.scalar) ||
    budget?.type !== ConfigValueTypes.SCALAR ||
    typeof budget.scalar !== "number" ||
    hosts === undefined
  ) {
    return undefined;
  }
  return { value: { mode: mode.scalar, hosts, maxTotalChars: budget.scalar } };
}

function withValue(
  entry: InstanceConfigEntry,
  value: ConfigValue | undefined,
): InstanceConfigEntry {
  const { value: _replaced, ...kept } = entry;
  return value === undefined ? kept : { ...kept, value };
}

function toConfigValue(
  key: string,
  policy: LinkFetchPolicy,
): ConfigValue | undefined {
  if (key === InstanceConfigKeys.LINK_FETCH_MODE) {
    return { type: ConfigValueTypes.SCALAR, scalar: policy.mode };
  }
  if (key === InstanceConfigKeys.LINK_FETCH_MAX_CHARS) {
    return { type: ConfigValueTypes.SCALAR, scalar: policy.maxTotalChars };
  }
  // The read sends no hosts value for an empty list.
  return policy.hosts.length === 0
    ? undefined
    : { type: ConfigValueTypes.LIST, items: policy.hosts };
}

const FORM_KEYS: ReadonlySet<string> = new Set([
  InstanceConfigKeys.LINK_FETCH_MODE,
  InstanceConfigKeys.LINK_FETCH_HOSTS,
  InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
]);

/** The read's keys with the saved form written in, as the read would answer it. */
export function writeLinkFetchValue(
  keys: readonly InstanceConfigEntry[],
  policy: LinkFetchPolicy,
): readonly InstanceConfigEntry[] {
  return keys.map((entry) =>
    FORM_KEYS.has(entry.key)
      ? withValue(entry, toConfigValue(entry.key, policy))
      : entry,
  );
}

/** Whether two forms fetch the same links: the hosts are a set, so their order is no change. */
export function isSameLinkFetch(
  one: LinkFetchPolicy,
  other: LinkFetchPolicy,
): boolean {
  if (one.mode !== other.mode || one.maxTotalChars !== other.maxTotalChars) {
    return false;
  }
  const hosts = new Set(one.hosts);
  const otherHosts = new Set(other.hosts);
  return (
    hosts.size === otherHosts.size &&
    [...hosts].every((host) => otherHosts.has(host))
  );
}

export function toLinkFetchDraft(policy: LinkFetchPolicy): LinkFetchDraft {
  return {
    mode: policy.mode,
    // A stored host is listed once, so its text names its row.
    hosts: policy.hosts.map((host) => ({
      id: `${SAVED_HOST_ID_PREFIX}${host}`,
      text: host,
    })),
    budget: String(policy.maxTotalChars),
  };
}

function isHost(text: string): boolean {
  return (
    text.length <= LinkFetchHostRules.MAX_LENGTH &&
    LinkFetchHostRules.PATTERN.test(text)
  );
}

function parseBudget(text: string): number | undefined {
  const trimmed = text.trim();
  const budget = WHOLE_NUMBER.test(trimmed) ? Number(trimmed) : Number.NaN;
  return Number.isSafeInteger(budget) && budget > 0 ? budget : undefined;
}

/** The hosts an allowlist would save, each once in typed order, and the rows that hold no host name. Blank rows are left out. */
function checkHosts(rows: readonly HostDraft[]): {
  readonly hosts: readonly string[];
  readonly badHostIds: ReadonlySet<string>;
} {
  const hosts = new Set<string>();
  const badHostIds = new Set<string>();
  for (const row of rows) {
    const text = row.text.trim();
    if (text === "") {
      continue;
    }
    if (isHost(text)) {
      hosts.add(text);
    } else {
      badHostIds.add(row.id);
    }
  }
  return { hosts: [...hosts], badHostIds };
}

/** The form a draft would save, as the server's own rule reads it, or each reason it cannot. */
export function checkLinkFetchDraft(draft: LinkFetchDraft): CheckedLinkFetch {
  const budget = parseBudget(draft.budget);
  const allowlist = draft.mode === LinkFetchModes.ALLOWLIST;
  const checked = allowlist
    ? checkHosts(draft.hosts)
    : { hosts: [], badHostIds: new Set<string>() };
  const problems: LinkFetchProblems = {
    badHostIds: checked.badHostIds,
    noHost:
      allowlist && checked.hosts.length === 0 && checked.badHostIds.size === 0,
    tooManyHosts: checked.hosts.length > LinkFetchBounds.MAX_HOSTS,
    badBudget: budget === undefined,
  };
  const blocked =
    problems.badHostIds.size > 0 ||
    problems.noHost ||
    problems.tooManyHosts ||
    budget === undefined;
  if (blocked) {
    return { ok: false, problems };
  }
  return {
    ok: true,
    value: { mode: draft.mode, hosts: checked.hosts, maxTotalChars: budget },
  };
}

export function parseLinkFetchDraft(
  draft: LinkFetchDraft,
): ParsedDraft<LinkFetchPolicy> {
  const checked = checkLinkFetchDraft(draft);
  return checked.ok ? checked : { ok: false };
}

/** The body a save sends: hosts only under the allowlist, since the server refuses them under any other mode. */
export function toLinkFetchForm(policy: LinkFetchPolicy): LinkFetchForm {
  const { mode, hosts, maxTotalChars } = policy;
  return mode === LinkFetchModes.ALLOWLIST
    ? { mode, hosts, maxTotalChars }
    : { mode, maxTotalChars };
}

/** Why the host list cannot be saved, one reason at a time; absent when it can. */
export function describeHostProblem(
  t: TFunction,
  problems: LinkFetchProblems | undefined,
): string | undefined {
  if (problems === undefined) {
    return undefined;
  }
  if (problems.badHostIds.size > 0) {
    return t("instance.linkFetch.problem.badHost");
  }
  if (problems.noHost) {
    return t("instance.linkFetch.problem.noHost");
  }
  return problems.tooManyHosts
    ? t("instance.linkFetch.problem.tooManyHosts", {
        count: LinkFetchBounds.MAX_HOSTS,
      })
    : undefined;
}

/** A form in words, for the lines that name a change. */
export function describeLinkFetch(
  t: TFunction,
  policy: LinkFetchPolicy,
): string {
  if (policy.mode === LinkFetchModes.ALLOWLIST) {
    return t("instance.linkFetch.describe.allowlist", {
      count: policy.hosts.length,
    });
  }
  return policy.mode === LinkFetchModes.PUBLIC
    ? t("instance.linkFetch.describe.public")
    : t("instance.linkFetch.describe.off");
}

function listSavedHosts(policy: LinkFetchPolicy): readonly string[] {
  return policy.mode === LinkFetchModes.ALLOWLIST ? policy.hosts : [];
}

/** What a save changes beyond its mode, as marked lines: each host added, each removed, and the budget; absent when only the mode moves. */
export function describeLinkFetchChange(
  t: TFunction,
  from: LinkFetchPolicy,
  to: LinkFetchPolicy,
): ReadBack | undefined {
  const fromHosts = listSavedHosts(from);
  const toHosts = listSavedHosts(to);
  const added = toHosts.filter((host) => !fromHosts.includes(host));
  const removed = fromHosts.filter((host) => !toHosts.includes(host));
  const lines: ReadBackLine[] = [
    ...added.map((host) => ({
      id: `added:${host}`,
      text: host,
      mark: ChangeMarks.NEW,
    })),
    ...removed.map((host) => ({
      id: `removed:${host}`,
      text: host,
      mark: ChangeMarks.REMOVED,
    })),
  ];
  if (from.maxTotalChars !== to.maxTotalChars) {
    lines.push({
      id: "budget",
      text: t("instance.linkFetch.readBack.budget", {
        from: from.maxTotalChars,
        to: to.maxTotalChars,
      }),
      mark: ChangeMarks.CHANGED,
    });
  }
  if (lines.length === 0) {
    return undefined;
  }
  return { lead: t("instance.linkFetch.readBack.lead"), lines };
}

// The row-state steps below follow value-save's, comparing two forms as
// `isSameLinkFetch` does instead of by identity.

/** Whether the draft would change the form its edit started from; a draft that cannot be saved counts. */
export function isDirtyLinkFetchEdit(
  edit: ValueEdit<LinkFetchDraft, LinkFetchPolicy>,
): boolean {
  const parsed = parseLinkFetchDraft(edit.draft);
  return !parsed.ok || !isSameLinkFetch(parsed.value, edit.base.value);
}

/** The edit that still stands against the latest read: a draft that changes nothing stands only while the read holds the form it began on. */
export function pickLiveLinkFetchEdit(
  edit: ValueEdit<LinkFetchDraft, LinkFetchPolicy> | undefined,
  read: ValueReading<LinkFetchPolicy>,
): ValueEdit<LinkFetchDraft, LinkFetchPolicy> | undefined {
  if (edit === undefined) {
    return undefined;
  }
  const unmoved = isSameLinkFetch(read.value, edit.base.value);
  return unmoved || isDirtyLinkFetchEdit(edit) ? edit : undefined;
}

/** A save refused as stale, once the config is read again: the draft moves onto the fresh form, and a draft it already holds is clean. */
export function markLinkFetchStale(
  state: RowState<LinkFetchDraft, LinkFetchPolicy>,
  fresh: ValueReading<LinkFetchPolicy>,
): RowState<LinkFetchDraft, LinkFetchPolicy> {
  if (state.edit === undefined) {
    return state;
  }
  const rebased = { draft: state.edit.draft, base: fresh };
  if (!isDirtyLinkFetchEdit(rebased)) {
    return CLEAN_ROW;
  }
  return {
    edit: rebased,
    outcome: { kind: RowOutcomeKinds.STALE, theirs: fresh.value },
  };
}
