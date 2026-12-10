import type { LoadedInstanceConfig } from "generators/instance-config";
import type { StoredTracker } from "generators/stored-trackers";
import type { TrackerConfig } from "generators/trackers";
import type { ConnectionStore, InstanceSettingsStore } from "persistence";
import type { ConnectionType } from "types/connections";
import type { ValueOf } from "types/utils";
import type { SaveSettingDeps } from "../../instance-settings/types";
import type { SettingValuesRouteDeps } from "../setting-values/types";

export interface TrackersRouteDeps extends SettingValuesRouteDeps {
  /** The config file, read for `siblingRepos` alone; omitted = the zero-config defaults. */
  readonly instanceConfig?: LoadedInstanceConfig;
}

export interface RouteContext {
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
  /** Read through `list` alone: no secret reaches a save. */
  readonly connections: Pick<ConnectionStore, "list">;
  readonly fileSiblingRepos: boolean;
}

/** Why an add or a change is refused before the save rules. */
export const TrackerSaveFailures = {
  /** The entry breaks the file's schema. */
  INVALID: "invalid",
  /** The entry being changed is on no list. */
  NOT_FOUND: "not-found",
  /** A Notion or Jira entry while its type has no active Connection. */
  NOT_CONNECTED: "not-connected",
  /** The list would break the file's rules across entries. */
  CONFLICT: "conflict",
} as const;
export type TrackerSaveFailure = ValueOf<typeof TrackerSaveFailures>;

export interface TrackerSaveInput {
  /** The entry as the body sends it. */
  readonly raw: unknown;
  /** The stored entries the list rules are judged against. */
  readonly stored: readonly StoredTracker[];
  /** The Connection types with an `active` row. */
  readonly activeTypes: ReadonlySet<ConnectionType>;
  /** The entry a change replaces; absent for an add. */
  readonly replacing?: bigint;
}

export interface JudgedTrackerSave {
  readonly tracker: TrackerConfig;
  /** The entry a change replaces. */
  readonly replaced?: StoredTracker;
}
