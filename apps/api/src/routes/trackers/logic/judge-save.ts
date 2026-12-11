// Whether an add or a change may reach the save rules: the entry by the
// file's own schema, a Notion or Jira entry by its type's active Connection,
// and the list it would make by the file's rules across entries, judged
// against the stored entries less the one a change replaces.
import {
  checkTrackerEntry,
  checkTrackerList,
} from "generators/stored-trackers";
import type { TrackerConfig } from "generators/trackers";
import {
  TrackerConnectionTypes,
  type TrackerConnectionType,
} from "types/connections";
import { TicketTrackers } from "types/trackers";
import type { Result } from "types/utils";
import {
  TrackerSaveFailures,
  type JudgedTrackerSave,
  type TrackerSaveFailure,
  type TrackerSaveInput,
} from "../types";

/** The Connection a tracker reads through; GitHub's is the App's own. */
function findTrackerConnectionType(
  tracker: TrackerConfig,
): TrackerConnectionType | undefined {
  if (tracker.kind === TicketTrackers.NOTION) {
    return TrackerConnectionTypes.NOTION;
  }
  if (tracker.kind === TicketTrackers.JIRA) {
    return TrackerConnectionTypes.JIRA;
  }
  return undefined;
}

export function judgeTrackerSave(
  input: TrackerSaveInput,
): Result<JudgedTrackerSave, TrackerSaveFailure> {
  const checked = checkTrackerEntry(input.raw);
  if (!checked.ok) {
    return { ok: false, error: TrackerSaveFailures.INVALID };
  }
  const tracker = checked.value;

  const replaced =
    input.replacing === undefined
      ? undefined
      : input.stored.find((entry) => entry.id === input.replacing);
  if (input.replacing !== undefined && replaced === undefined) {
    return { ok: false, error: TrackerSaveFailures.NOT_FOUND };
  }
  const type = findTrackerConnectionType(tracker);
  if (type !== undefined && !input.activeTypes.has(type)) {
    return { ok: false, error: TrackerSaveFailures.NOT_CONNECTED };
  }

  const others = input.stored
    .filter((entry) => entry.id !== input.replacing)
    .map((entry) => entry.tracker);
  if (!checkTrackerList([...others, tracker]).ok) {
    return { ok: false, error: TrackerSaveFailures.CONFLICT };
  }
  const judged = replaced === undefined ? { tracker } : { tracker, replaced };
  return { ok: true, value: judged };
}
