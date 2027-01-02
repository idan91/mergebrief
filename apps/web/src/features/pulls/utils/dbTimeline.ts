// Timeline points represent brief heads; a Delta is a comparison.
// The selected revision's own base drives the brief GET because bases can drift.
import type { RevisionSummary } from "../types";
import {
  buildRevisionTimeline,
  type RevisionPoint,
  type RevisionTimelineView,
} from "@web/features/brief/model";

export interface DbTimelineSelection {
  /** All browsable points, ordered by `headIndex` ascending (latest last). */
  readonly points: readonly RevisionSummary[];
  readonly selected: RevisionSummary;
  /** Index of `selected` within `points`. */
  readonly selectedIndex: number;
  /**
   * True when a `?rev=` was requested but is not a known revision: the
   * selection fell back to latest so a stale deep link renders SOMETHING with
   * a polite note, never a 404.
   */
  readonly degraded: boolean;
}

/**
 * `rev` addresses a brief by its index. An unknown one degrades to latest;
 * absent revisions return undefined.
 */
export function resolveDbTimeline(
  revisions: readonly RevisionSummary[] | undefined,
  rev: number | undefined,
): DbTimelineSelection | undefined {
  if (revisions === undefined || revisions.length === 0) {
    return undefined;
  }
  const points = revisions.toSorted((a, b) => a.headIndex - b.headIndex);
  const latestIndex = points.length - 1;
  const requestedIndex = points.findIndex((point) => point.headIndex === rev);
  const degraded = rev !== undefined && requestedIndex === -1;
  const selectedIndex = requestedIndex === -1 ? latestIndex : requestedIndex;
  const selected = points[selectedIndex];
  // `selectedIndex` is always in range (findIndex hit, or the clamped latest),
  // so `selected` is defined, the guard is TypeScript narrowing only.
  if (selected === undefined) {
    return undefined;
  }
  return {
    points,
    selected,
    selectedIndex,
    degraded,
  };
}

/** A DB revision's key in the timeline: its brief index, which `rev` names. */
export function formatRevisionKey(point: RevisionSummary): string {
  return String(point.headIndex);
}

/** The DB route's rows; the selected revision is current. */
export function buildRevisionTimelineViewFromDb(
  selection: DbTimelineSelection,
): RevisionTimelineView {
  const points = selection.points.map(
    (point, position): RevisionPoint => ({
      key: formatRevisionKey(point),
      ordinal: point.headIndex,
      headSha: point.headSha,
      current: position === selection.selectedIndex,
      at: point.generatedAt,
    }),
  );
  return buildRevisionTimeline(points);
}

/** The revision a timeline row's key names; undefined for a stale key. */
export function findDbTimelinePoint(
  selection: DbTimelineSelection,
  key: string,
): RevisionSummary | undefined {
  return selection.points.find((point) => formatRevisionKey(point) === key);
}
