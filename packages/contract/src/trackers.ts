// The instance's trackers an Operator edits on Connections: one entry per
// board, in the config file's `trackers:` entry shape without `siblingRepos`,
// which stays in the file. Every id and revision is a decimal string.
import type { TicketTrackers } from "types/trackers";

export const TrackerQueryKeys = {
  /** A removal: the revision of the reading the Operator removed from. */
  READ_REVISION: "readRevision",
} as const;

export interface NotionTrackerForm {
  readonly kind: typeof TicketTrackers.NOTION;
  /** The key prefix a reference to the board starts with, such as `ACME` in `ACME-12`. */
  readonly keyPrefix: string;
  /** The board's database or data source id, stored without dashes. */
  readonly databaseId: string;
}

export interface JiraTrackerForm {
  readonly kind: typeof TicketTrackers.JIRA;
  /** Stored in capitals. */
  readonly projectKeys: readonly string[];
}

export interface GitHubTrackerForm {
  readonly kind: typeof TicketTrackers.GITHUB;
  /** `owner/repo`, where a bare `#N` resolves; absent is the PR's own repo. */
  readonly issuesRepo?: string;
}

/** One tracker as a save sends it and a read answers it. */
export type TrackerForm =
  | NotionTrackerForm
  | JiraTrackerForm
  | GitHubTrackerForm;

export interface TrackerEntryView {
  /** The entry's own id; a change or a removal names it. A change gives the entry a new id. */
  readonly id: string;
  readonly tracker: TrackerForm;
}

/** `read-trackers`: every stored tracker that parses, in stored order. */
export interface TrackersView {
  /** The revision of this reading; a save sends it back as `readRevision`. */
  readonly revision: string;
  readonly entries: readonly TrackerEntryView[];
  /** The file's `siblingRepos` as runs apply it: off while no GitHub tracker is stored. */
  readonly siblingRepos: boolean;
}

/** `add-tracker` and `change-tracker`: the whole entry. */
export interface SaveTrackerBody {
  readonly tracker: TrackerForm;
  readonly readRevision: string;
}

/** The answer to an add or a change: the entry as stored. */
export interface TrackerSavedResponse {
  readonly revision: string;
  readonly entry: TrackerEntryView;
}

export interface TrackerRemovedResponse {
  readonly revision: string;
}
