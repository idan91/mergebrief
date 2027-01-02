import type { TFunction } from "i18next";
import { type Concern, Concerns, type ConcernRollup } from "brief-core/types";

import { getConcernLabel } from "../../../../model/utils/view-model";
import { MIN_SPLIT_CONCERNS } from "./consts";
import {
  SplitSegmentKinds,
  type AttributedConcernShare,
  type ConcernSegment,
  type ConcernShare,
  type UnattributedRemainderShare,
} from "./types";

interface RemainderLines {
  added: number;
  deleted: number;
}

type ShareSegment =
  | Pick<AttributedConcernShare, "kind" | "concern">
  | Pick<UnattributedRemainderShare, "kind">;

interface WorkingShare {
  share: ConcernShare;
  remainder: number;
}

/**
 * Vocabulary-ordered concern shares, then the Unattributed remainder when it
 * has leftover lines. Percents apportion over the whole diff (attributed +
 * remainder) by largest remainder, so they always sum to exactly 100.
 */
export function computeConcernShares(
  rollup: ConcernRollup[],
  remainder?: RemainderLines,
): ConcernShare[] {
  const leftoverCount =
    remainder === undefined ? 0 : remainder.added + remainder.deleted;
  const remainderLines = leftoverCount > 0 ? remainder : undefined;
  const attributedTotal = rollup.reduce(
    (sum, entry) => sum + entry.added + entry.deleted,
    0,
  );
  const total = attributedTotal + leftoverCount;

  const byConcern = new Map<Concern, { added: number; deleted: number }>();
  for (const entry of rollup) {
    const current = byConcern.get(entry.concern) ?? { added: 0, deleted: 0 };
    current.added += entry.added;
    current.deleted += entry.deleted;
    byConcern.set(entry.concern, current);
  }

  const working: WorkingShare[] = Object.values(Concerns).flatMap((concern) => {
    const entry = byConcern.get(concern);
    if (entry === undefined || (entry.added === 0 && entry.deleted === 0)) {
      return [];
    }
    const segment = { kind: SplitSegmentKinds.CONCERN, concern };
    return [buildWorkingShare(segment, entry, total)];
  });

  if (remainderLines !== undefined) {
    const segment = { kind: SplitSegmentKinds.UNATTRIBUTED_REMAINDER };
    working.push(buildWorkingShare(segment, remainderLines, total));
  }

  const leftover =
    100 - working.reduce((sum, item) => sum + item.share.percent, 0);
  const byRemainder = working.toSorted((a, b) => b.remainder - a.remainder);
  for (const { share } of byRemainder.slice(0, leftover)) {
    share.percent += 1;
  }

  return working.map((item) => item.share);
}

function buildWorkingShare(
  segment: ShareSegment,
  { added, deleted }: RemainderLines,
  total: number,
): WorkingShare {
  const exact = ((added + deleted) / total) * 100;
  const percent = Math.floor(exact);

  return {
    share: { ...segment, added, deleted, percent },
    remainder: exact - percent,
  };
}

/** A Split says something only across two concerns; the remainder does not count. */
export function hasConcernSplit(shares: readonly ConcernShare[]): boolean {
  const concerns = shares.filter(
    (share) => share.kind === SplitSegmentKinds.CONCERN,
  );
  return concerns.length >= MIN_SPLIT_CONCERNS;
}

/** Names each share for display; the remainder takes the Unattributed label. */
export function labelConcernShares(
  t: TFunction,
  shares: readonly ConcernShare[],
): ConcernSegment[] {
  return shares.map((share) => {
    const lines = share.added + share.deleted;
    const percentLabel =
      share.percent === 0 && lines > 0 ? "<1" : String(share.percent);
    if (share.kind === SplitSegmentKinds.UNATTRIBUTED_REMAINDER) {
      return {
        key: share.kind,
        percentLabel,
        name: t("brief.unattributed.label"),
        share,
      };
    }
    return {
      key: share.concern,
      percentLabel,
      concern: share.concern,
      name: getConcernLabel(t, share.concern),
      share,
    };
  });
}
