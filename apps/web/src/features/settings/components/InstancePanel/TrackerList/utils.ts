import type { TrackerEntryView, TrackerForm } from "contract";
import { checkTrackerList } from "generators/stored-trackers";
import type { TrackerConfig } from "generators/trackers";
import type { TFunction } from "i18next";
import {
  ConfigValueTypes,
  TicketTrackers,
  TrackerEntryRules,
  type TicketTracker,
} from "types";

import type { InstanceConfigEntry } from "../../../types";
import type { RemovalAsk } from "../RemovalDialog/types";

import {
  PROJECT_KEY_SEPARATOR,
  REMOVAL_COPY,
  SINGLE_KINDS,
  TRACKER_KINDS,
} from "./consts";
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
/** A database id shows its first and last characters; the copy control writes it whole. */
const SHORT_ID_HEAD = 8;
const SHORT_ID_TAIL = 5;
const SHORT_ID_ELLIPSIS = "\u2026";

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

function toTrackerConfig(tracker: TrackerForm): TrackerConfig {
  return tracker.kind === TicketTrackers.JIRA
    ? { ...tracker, projectKeys: [...tracker.projectKeys] }
    : tracker;
}

/** Whether saving `tracker` breaks a rule across the list, by the server's own check, against the entries less the one it replaces. */
export function clashesWithList(
  tracker: TrackerForm,
  entries: readonly TrackerEntryView[],
  replacedId: string | undefined,
): boolean {
  const others = entries.filter((entry) => entry.id !== replacedId);
  const list = [...others.map((entry) => entry.tracker), tracker];
  return !checkTrackerList(list.map(toTrackerConfig)).ok;
}

/** The kinds the list already holds its one of, which take no second. */
export function listTakenKinds(
  entries: readonly TrackerEntryView[],
): ReadonlySet<TicketTracker> {
  const kinds = entries.map((entry) => entry.tracker.kind);
  return new Set(kinds.filter((kind) => SINGLE_KINDS.has(kind)));
}

/** A tracker's name as a row and a summary say it: a Notion board carries its prefix. */
export function describeTrackerLabel(tracker: TrackerForm): string {
  const { name } = findKindCopy(tracker.kind);
  return tracker.kind === TicketTrackers.NOTION
    ? `${name} ${tracker.keyPrefix}`
    : name;
}

/** A database id as a row shows it: its start and end around an ellipsis, or whole when it is short. */
export function shortenDatabaseId(id: string): string {
  if (id.length <= SHORT_ID_HEAD + SHORT_ID_TAIL + 1) {
    return id;
  }
  return `${id.slice(0, SHORT_ID_HEAD)}${SHORT_ID_ELLIPSIS}${id.slice(-SHORT_ID_TAIL)}`;
}

/** What a stored tracker reads, as its line says it: a caption, the value, and a Notion board's database. */
function sayTrackerLine(
  t: TFunction,
  tracker: TrackerForm,
): Omit<TrackerRowView, "id" | "label"> {
  if (tracker.kind === TicketTrackers.NOTION) {
    return {
      caption: t("instance.trackers.line.board"),
      value: tracker.keyPrefix,
      databaseId: tracker.databaseId,
      shortId: shortenDatabaseId(tracker.databaseId),
    };
  }
  if (tracker.kind === TicketTrackers.JIRA) {
    const count = tracker.projectKeys.length;
    return {
      caption: t("instance.trackers.line.projects", { count }),
      value: tracker.projectKeys.join(PROJECT_KEYS_JOINER),
      databaseId: undefined,
      shortId: undefined,
    };
  }
  const { issuesRepo } = tracker;
  return {
    caption: t("instance.trackers.line.issues"),
    value: issuesRepo ?? t("instance.trackers.line.ownRepository"),
    databaseId: undefined,
    shortId: undefined,
  };
}

/** What a removal's confirmation names: a Notion board's prefix, or the Jira projects; a kind says only the one it has. */
interface RemovalTarget {
  readonly board: string;
  readonly projects: string;
}

function readRemovalTarget(tracker: TrackerForm): RemovalTarget {
  if (tracker.kind === TicketTrackers.NOTION) {
    return { board: tracker.keyPrefix, projects: "" };
  }
  if (tracker.kind === TicketTrackers.JIRA) {
    const projects = tracker.projectKeys.join(PROJECT_KEYS_JOINER);
    return { board: "", projects };
  }
  return { board: "", projects: "" };
}

/** The confirmation a tracker's removal asks: the board or projects by name, and that the service itself is untouched. */
export function sayRemovalAsk(
  t: TFunction,
  tracker: TrackerForm,
  opener: HTMLElement,
): RemovalAsk {
  const copy = REMOVAL_COPY[tracker.kind];
  const { board, projects } = readRemovalTarget(tracker);
  return {
    title: t(copy.title, { board, projects }),
    body: t(copy.body, { board, projects }),
    confirmLabel: t(copy.confirm),
    opener,
  };
}

export function toTrackerRowView(
  t: TFunction,
  entry: TrackerEntryView,
): TrackerRowView {
  const { tracker } = entry;
  return {
    id: entry.id,
    label: describeTrackerLabel(tracker),
    ...sayTrackerLine(t, tracker),
  };
}

/** The name the tracker state knows a kind's add control by, where focus lands after a removal. */
export function nameAddControl(kind: TicketTracker): string {
  return `add:${kind}`;
}

/** The name the tracker state knows an entry's Edit by, where focus lands after its save. */
export function nameEditControl(entryId: string): string {
  return `edit:${entryId}`;
}

/** Whether focus has nowhere to be: on no element, on the page itself, or inside something hidden, such as the form a save just closed. */
export function isFocusLost(active: Element | null): boolean {
  return (
    active === null ||
    active === active.ownerDocument.body ||
    active.closest("[hidden]") !== null
  );
}

/** Whether the config file turns siblingRepos on: the row's value, true only as the literal. */
export function isSiblingReposOnInFile(
  entry: InstanceConfigEntry | undefined,
): boolean {
  const value = entry?.value;
  return value?.type === ConfigValueTypes.SCALAR && value.scalar === true;
}
