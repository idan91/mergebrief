import type { TrackerEntryView, TrackerForm } from "contract";
import type { TFunction } from "i18next";
import {
  ConfigValueTypes,
  TicketTrackers,
  TrackerEntryRules,
  type TicketTracker,
} from "types";

import type { InstanceConfigEntry } from "../../../types";

import { PROJECT_KEY_SEPARATOR, SINGLE_KINDS, TRACKER_KINDS } from "./consts";
import {
  TrackerFields,
  type CheckedTrackerDraft,
  type TrackerDraft,
  type TrackerField,
  type TrackerKindCopy,
  type TrackerRowView,
} from "./types";

const EMPTY_DRAFT: Omit<TrackerDraft, "kind"> = {
  keyPrefix: "",
  databaseId: "",
  projectKeys: "",
  issuesRepo: "",
};
const PROJECT_KEYS_JOINER = ", ";

export function findKindCopy(kind: TicketTracker): TrackerKindCopy {
  const copy = TRACKER_KINDS.find((item) => item.kind === kind);
  if (copy === undefined) {
    throw new Error("a tracker kind has no copy");
  }
  return copy;
}

/** The form's fields as a stored tracker fills them, or empty for a new one of `kind`. */
export function toTrackerDraft(
  tracker: TrackerForm | TicketTracker,
): TrackerDraft {
  if (typeof tracker === "string") {
    return { ...EMPTY_DRAFT, kind: tracker };
  }
  if (tracker.kind === TicketTrackers.NOTION) {
    const { keyPrefix, databaseId } = tracker;
    return { ...EMPTY_DRAFT, kind: tracker.kind, keyPrefix, databaseId };
  }
  if (tracker.kind === TicketTrackers.JIRA) {
    const projectKeys = tracker.projectKeys.join(PROJECT_KEYS_JOINER);
    return { ...EMPTY_DRAFT, kind: tracker.kind, projectKeys };
  }
  const issuesRepo = tracker.issuesRepo ?? "";
  return { ...EMPTY_DRAFT, kind: tracker.kind, issuesRepo };
}

function splitProjectKeys(text: string): readonly string[] {
  return text.split(PROJECT_KEY_SEPARATOR).filter((key) => key !== "");
}

function checkProjectKeys(keys: readonly string[]): boolean {
  const { JIRA_PROJECT_KEY_PATTERN, MAX_JIRA_PROJECT_KEYS } = TrackerEntryRules;
  const counted = keys.length > 0 && keys.length <= MAX_JIRA_PROJECT_KEYS;
  return counted && keys.every((key) => JIRA_PROJECT_KEY_PATTERN.test(key));
}

/** The entry a draft would save, as the config file's own rules read it, or each field that breaks one. */
export function checkTrackerDraft(draft: TrackerDraft): CheckedTrackerDraft {
  const bad = new Set<TrackerField>();
  const { KEY_PREFIX_PATTERN, NOTION_ID_PATTERN, OWNER_REPO_PATTERN } =
    TrackerEntryRules;
  if (draft.kind === TicketTrackers.NOTION) {
    const keyPrefix = draft.keyPrefix.trim();
    const databaseId = draft.databaseId.trim();
    if (!KEY_PREFIX_PATTERN.test(keyPrefix)) {
      bad.add(TrackerFields.KEY_PREFIX);
    }
    if (!NOTION_ID_PATTERN.test(databaseId)) {
      bad.add(TrackerFields.DATABASE_ID);
    }
    return bad.size > 0
      ? { ok: false, badFields: bad }
      : { ok: true, value: { kind: draft.kind, keyPrefix, databaseId } };
  }
  if (draft.kind === TicketTrackers.JIRA) {
    const projectKeys = splitProjectKeys(draft.projectKeys);
    return checkProjectKeys(projectKeys)
      ? { ok: true, value: { kind: draft.kind, projectKeys } }
      : { ok: false, badFields: new Set([TrackerFields.PROJECT_KEYS]) };
  }
  const issuesRepo = draft.issuesRepo.trim();
  if (issuesRepo === "") {
    return { ok: true, value: { kind: draft.kind } };
  }
  return OWNER_REPO_PATTERN.test(issuesRepo)
    ? { ok: true, value: { kind: draft.kind, issuesRepo } }
    : { ok: false, badFields: new Set([TrackerFields.ISSUES_REPO]) };
}

/** Whether the draft differs from the fields it began as. */
export function isDirtyTrackerDraft(
  draft: TrackerDraft,
  base: TrackerDraft,
): boolean {
  return (
    draft.kind !== base.kind ||
    draft.keyPrefix !== base.keyPrefix ||
    draft.databaseId !== base.databaseId ||
    draft.projectKeys !== base.projectKeys ||
    draft.issuesRepo !== base.issuesRepo
  );
}

/** The kinds another entry already holds once, so the form offers no second one. */
export function listTakenKinds(
  entries: readonly TrackerEntryView[],
  editingId: string | undefined,
): ReadonlySet<TicketTracker> {
  const others = entries.filter((entry) => entry.id !== editingId);
  const kinds = others.map((entry) => entry.tracker.kind);
  return new Set(kinds.filter((kind) => SINGLE_KINDS.has(kind)));
}

/** A tracker's name as a row and a summary say it: a Notion board carries its prefix. */
export function describeTrackerLabel(tracker: TrackerForm): string {
  const { name } = findKindCopy(tracker.kind);
  return tracker.kind === TicketTrackers.NOTION
    ? `${name} ${tracker.keyPrefix}`
    : name;
}

function describeTrackerDetail(t: TFunction, tracker: TrackerForm): string {
  if (tracker.kind === TicketTrackers.NOTION) {
    return t("instance.trackers.detail.notion", { id: tracker.databaseId });
  }
  if (tracker.kind === TicketTrackers.JIRA) {
    return t("instance.trackers.detail.jira", {
      count: tracker.projectKeys.length,
      keys: tracker.projectKeys.join(PROJECT_KEYS_JOINER),
    });
  }
  return tracker.issuesRepo === undefined
    ? t("instance.trackers.detail.githubOwn")
    : t("instance.trackers.detail.githubRepo", { repo: tracker.issuesRepo });
}

export function toTrackerRowView(
  t: TFunction,
  entry: TrackerEntryView,
): TrackerRowView {
  const { tracker } = entry;
  return {
    id: entry.id,
    kind: tracker.kind,
    mark: findKindCopy(tracker.kind).mark,
    label: describeTrackerLabel(tracker),
    detail: describeTrackerDetail(t, tracker),
  };
}

/** Whether the config file turns siblingRepos on: the row's value, true only as the literal. */
export function isSiblingReposOnInFile(
  entry: InstanceConfigEntry | undefined,
): boolean {
  const value = entry?.value;
  return value?.type === ConfigValueTypes.SCALAR && value.scalar === true;
}
