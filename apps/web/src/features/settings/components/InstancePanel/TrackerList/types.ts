import type { TrackerForm } from "contract";
import type { TranslationKey } from "i18n";
import type { TicketTracker, ValueOf } from "types";

import type { IconName } from "@web/components/Icon/types";

/** A tracker kind as its row and its forms name it: a proper noun, its mark, and the words of its add line. */
export interface TrackerKindCopy {
  readonly kind: TicketTracker;
  readonly name: string;
  readonly mark: IconName;
  /** The control that opens a new tracker's form. */
  readonly addKey: TranslationKey;
  /** The new tracker's form's name, which takes the kind's name. */
  readonly addFormKey: TranslationKey;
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

export const IssueSources = { LOCAL: "local", SHARED: "shared" } as const;
export type IssueSource = ValueOf<typeof IssueSources>;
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

/** The one form open across the kinds: a new tracker's, which its kind's add control opened, or the one an entry's Edit opened. */
export type OpenTrackerForm =
  | { readonly mode: typeof TrackerFormModes.ADD; readonly kind: TicketTracker }
  | { readonly mode: typeof TrackerFormModes.EDIT; readonly entryId: string };

/** One stored tracker as its line under the service's row says it. */
export interface TrackerRowView {
  readonly id: string;
  /** The kind's name, and a Notion board's prefix after it: what Edit and Remove name. */
  readonly label: string;
  /** What the value is: a board, the projects, the issues. */
  readonly caption: string;
  readonly value: string;
  /** A Notion board's database: the full id, which its copy control writes. */
  readonly databaseId: string | undefined;
  /** The database id as the row shows it: its start and end. */
  readonly shortId: string | undefined;
}
