import type { TrackerForm } from "contract";
import type { TicketTracker, ValueOf } from "types";

import type { BadgeColor } from "@web/components/Badge";
import type { IconName } from "@web/components/Icon/types";

/** A tracker kind as a row and the form name it: a proper noun and its mark. */
export interface TrackerKindCopy {
  readonly kind: TicketTracker;
  readonly name: string;
  readonly mark: IconName;
}

/** The form's text fields, each as typed; a kind reads only its own. */
export interface TrackerDraft {
  readonly kind: TicketTracker;
  readonly keyPrefix: string;
  readonly databaseId: string;
  /** Jira project keys as typed, split on commas and spaces. */
  readonly projectKeys: string;
  readonly issuesRepo: string;
}

export const TrackerFields = {
  KEY_PREFIX: "keyPrefix",
  DATABASE_ID: "databaseId",
  PROJECT_KEYS: "projectKeys",
  ISSUES_REPO: "issuesRepo",
} as const;
export type TrackerField = ValueOf<typeof TrackerFields>;

/** A draft as the server's own rules read it: the entry it would save, or the fields that break a rule. */
export type CheckedTrackerDraft =
  | { readonly ok: true; readonly value: TrackerForm }
  | { readonly ok: false; readonly badFields: ReadonlySet<TrackerField> };

export const TrackerFormModes = {
  ADD: "add",
  EDIT: "edit",
} as const;

/** The one form open under the list: a new tracker's of the kind Add tracker's menu chose, or the one an entry's Edit opened. */
export type OpenTrackerForm =
  | { readonly mode: typeof TrackerFormModes.ADD; readonly kind: TicketTracker }
  | { readonly mode: typeof TrackerFormModes.EDIT; readonly entryId: string };

/** Where the Connection a tracker reads through stands, as that Connection's own row says it. */
export interface TrackerConnectionBadge {
  readonly label: string;
  readonly color: BadgeColor;
  /** Names the Connection the badge speaks of. */
  readonly title: string;
}

/** One kind as Add tracker's menu offers it. */
export interface TrackerKindChoice extends TrackerKindCopy {
  /** Set for a kind the list already holds its one of. */
  readonly unavailableReason: string | undefined;
}

/** One stored tracker as its row says it. */
export interface TrackerRowView {
  readonly id: string;
  readonly kind: TicketTracker;
  readonly mark: IconName;
  /** The kind's name, and a Notion board's prefix after it. */
  readonly label: string;
  readonly detail: string;
  /** Absent for a kind that reads through no Connection, and until the Connections are read. */
  readonly connection: TrackerConnectionBadge | undefined;
}
