import type { TranslationKey } from "i18n";
import {
  SettingsPassphraseLimits,
  TicketTrackers,
  TrackerConnectionTypes,
  type TicketTracker,
  type TrackerConnectionType,
} from "types";

import { ApiErrorCodes } from "@web/data/apiFetch";
import { IconNames } from "@web/components/Icon/types";
import type { ListNotice } from "../allowed-lists/types";
import type { ValueSaveCopy } from "../value-save/types";
import {
  TrackerFields,
  type TrackerField,
  type TrackerKindCopy,
} from "./types";

/** The kinds in the order the Connections list draws their rows. */
export const TRACKER_KINDS: readonly TrackerKindCopy[] = [
  {
    kind: TicketTrackers.NOTION,
    name: "Notion",
    mark: IconNames.NOTION,
    addKey: "instance.trackers.addKind.notion",
    addFormKey: "instance.trackers.form.add",
  },
  {
    kind: TicketTrackers.JIRA,
    name: "Jira",
    mark: IconNames.JIRA,
    addKey: "instance.trackers.addKind.jira",
    addFormKey: "instance.trackers.form.add",
  },
  {
    kind: TicketTrackers.GITHUB,
    name: "GitHub Issues",
    mark: IconNames.GITHUB_MARK,
    addKey: "instance.trackers.addKind.github",
    addFormKey: "instance.trackers.form.setUp",
  },
];

export interface RemovalCopy {
  readonly title: TranslationKey;
  readonly body: TranslationKey;
  readonly confirm: TranslationKey;
}

/** What each kind's removal confirmation says: the target, and that the service itself is untouched. */
export const REMOVAL_COPY: Readonly<Record<TicketTracker, RemovalCopy>> = {
  [TicketTrackers.NOTION]: {
    title: "instance.removal.notion.title",
    body: "instance.removal.notion.body",
    confirm: "instance.removal.notion.confirm",
  },
  [TicketTrackers.JIRA]: {
    title: "instance.removal.jira.title",
    body: "instance.removal.jira.body",
    confirm: "instance.removal.jira.confirm",
  },
  [TicketTrackers.GITHUB]: {
    title: "instance.removal.github.title",
    body: "instance.removal.github.body",
    confirm: "instance.removal.github.confirm",
  },
};

/** The kinds a list holds once at most. */
export const SINGLE_KINDS: ReadonlySet<TicketTracker> = new Set([
  TicketTrackers.JIRA,
  TicketTrackers.GITHUB,
]);

/** The Connection each kind reads through; GitHub Issues reads through the App's own installation. */
export const KIND_CONNECTIONS: Readonly<
  Record<TicketTracker, TrackerConnectionType | undefined>
> = {
  [TicketTrackers.NOTION]: TrackerConnectionTypes.NOTION,
  [TicketTrackers.JIRA]: TrackerConnectionTypes.JIRA,
  [TicketTrackers.GITHUB]: undefined,
};

/** The fields each kind's form shows, in order. */
export const KIND_FIELDS: Readonly<
  Record<TicketTracker, readonly TrackerField[]>
> = {
  [TicketTrackers.NOTION]: [
    TrackerFields.KEY_PREFIX,
    TrackerFields.DATABASE_ID,
  ],
  [TicketTrackers.JIRA]: [TrackerFields.PROJECT_KEYS],
  [TicketTrackers.GITHUB]: [TrackerFields.ISSUES_REPO],
};

export interface TrackerFieldCopy {
  readonly label: TranslationKey;
  readonly hint: TranslationKey;
  readonly problem: TranslationKey;
}

export const FIELD_COPY: Readonly<Record<TrackerField, TrackerFieldCopy>> = {
  [TrackerFields.KEY_PREFIX]: {
    label: "instance.trackers.field.keyPrefix",
    hint: "instance.trackers.hint.keyPrefix",
    problem: "instance.trackers.problem.keyPrefix",
  },
  [TrackerFields.DATABASE_ID]: {
    label: "instance.trackers.field.databaseId",
    hint: "instance.trackers.hint.databaseId",
    problem: "instance.trackers.problem.databaseId",
  },
  [TrackerFields.PROJECT_KEYS]: {
    label: "instance.trackers.field.projectKeys",
    hint: "instance.trackers.hint.projectKeys",
    problem: "instance.trackers.problem.projectKeys",
  },
  [TrackerFields.ISSUES_REPO]: {
    label: "instance.trackers.field.issuesRepo",
    hint: "instance.trackers.hint.issuesRepo",
    problem: "instance.trackers.problem.issuesRepo",
  },
};

/** Jira project keys are typed as one line, split on commas and spaces. */
export const PROJECT_KEY_SEPARATOR = /[\s,]+/;

/** A tracker changed or removed since the page read the list. */
export const TRACKER_GONE: ListNotice = {
  key: "instance.trackers.problem.gone",
};

/** The saved tracker would break a rule across the list: a second GitHub or Jira tracker, a ninth tracker, or a prefix twice. */
export const TRACKER_CONFLICT: ListNotice = {
  key: "pulls.briefError.tracker-conflict",
};

export const TRACKER_SAVE_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.tracker-invalid" },
  passphraseLocked: {
    key: "instance.trackers.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
  refusals: {
    [ApiErrorCodes.TRACKER_INVALID]: {
      key: "pulls.briefError.tracker-invalid",
    },
    [ApiErrorCodes.TRACKER_NOT_CONNECTED]: {
      key: "pulls.briefError.tracker-not-connected",
    },
    [ApiErrorCodes.TRACKER_CONFLICT]: TRACKER_CONFLICT,
    [ApiErrorCodes.SETTING_ENTRY_EXISTS]: {
      key: "instance.trackers.problem.exists",
    },
    [ApiErrorCodes.NOT_FOUND]: TRACKER_GONE,
    [ApiErrorCodes.SETTING_CHANGED_SINCE_READ]: {
      key: "instance.trackers.problem.changed",
    },
  },
};
