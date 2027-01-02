import { TicketTrackers, type Result, type TicketTracker } from "types";
import type { ConfigError } from "generators";
import type { TrackerConfig } from "generators/trackers";
import { githubTracker } from "./github";
import { jiraTracker } from "./jira";
import { notionTracker } from "./notion";
import type { PrimaryRead, Tracker, TrackerRootDeps } from "./types";

/** Every tracker the parser scans for, in scan order. Adding one is a module plus a line here. */
export const TRACKERS: readonly Tracker[] = [
  githubTracker,
  notionTracker,
  jiraTracker,
];

/** The reads a root runs, one per tracker it can read; a primary dispatches to its own tracker's. */
export type TrackerReads = {
  readonly [Kind in TicketTracker]?: PrimaryRead | undefined;
};

/** The trackers a reads map can read, in registry order; what the parser treats as tickets. */
export function listReadableTrackers(reads: TrackerReads): TicketTracker[] {
  return TRACKERS.map((tracker) => tracker.kind).filter(
    (kind) => reads[kind] !== undefined,
  );
}

/**
 * One read per slot the root binds; a tracker the root does not bind is
 * never a read, so its references stay text. A bound slot that cannot
 * build (a Notion slot with no token on this deployment) refuses when it is
 * the repo's tracker, GitHub when the repo names none, and is otherwise
 * simply not a read.
 */
export function resolveTrackerReads(
  trackers: readonly TrackerConfig[],
  root: TrackerRootDeps,
): Result<TrackerReads, ConfigError> {
  const configured = new Set<TicketTracker>(
    trackers.map((tracker) => tracker.kind),
  );
  if (configured.size === 0) {
    configured.add(TicketTrackers.GITHUB);
  }
  const reads: { [Kind in TicketTracker]?: PrimaryRead | undefined } = {};

  for (const tracker of TRACKERS) {
    const { kind } = tracker;
    const transport = root.transports[kind];
    if (transport === undefined) {
      continue;
    }
    const read = tracker.createRead(root, transport);
    if (read.ok) {
      reads[kind] = read.value;
    } else if (configured.has(kind)) {
      return read;
    }
  }
  return { ok: true, value: reads };
}

export type {
  PrimaryRead,
  SharedRootDeps,
  TrackerCredentials,
  TrackerRootDeps,
} from "./types";
