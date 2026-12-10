import type { TrackerEntryView, TrackerForm, TrackersView } from "contract";
import {
  readStoredTrackers,
  resolveSiblingRepos,
  type StoredTracker,
} from "generators/stored-trackers";
import type { TrackerConfig } from "generators/trackers";
import type { InstanceSettingsReading } from "persistence";
import { TicketTrackers } from "types/trackers";

/** A tracker as the wire carries it: a GitHub entry with no `issuesRepo` carries no field for it. */
export function toTrackerForm(tracker: TrackerConfig): TrackerForm {
  if (tracker.kind !== TicketTrackers.GITHUB) {
    return tracker;
  }
  const { issuesRepo } = tracker;
  return issuesRepo === undefined
    ? { kind: tracker.kind }
    : { kind: tracker.kind, issuesRepo };
}

export function toTrackerEntryView(entry: StoredTracker): TrackerEntryView {
  return { id: String(entry.id), tracker: toTrackerForm(entry.tracker) };
}

/** Every stored entry that parses, the revision a save sends back, and `siblingRepos` as runs apply it. */
export function shapeTrackersView(
  reading: Pick<InstanceSettingsReading, "revision" | "entries">,
  fileSiblingRepos: boolean,
): TrackersView {
  const { entries } = readStoredTrackers(reading.entries);
  const trackers = entries.map((entry) => entry.tracker);
  return {
    revision: String(reading.revision),
    entries: entries.map(toTrackerEntryView),
    siblingRepos: resolveSiblingRepos(fileSiblingRepos, trackers),
  };
}
