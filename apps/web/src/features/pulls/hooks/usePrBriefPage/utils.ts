import type { TFunction } from "i18next";

import type { PrSearchChange } from "../../search/types";
import type { PrSummary } from "../../types";
import type { BriefRouteState } from "../../utils/briefRouteState";
import type { DbTimelineSelection } from "../../utils/dbTimeline";
import type {
  BriefHandOff,
  BriefHandOffInput,
  ReadOnlyReason,
  RevisionPosture,
  RevisionSpan,
} from "./types";

const SPAN_SEPARATOR = " ";
const SPANS_SEPARATOR = "\n";

/**
 * Base drift stays read-only because the rendered anchors may be wrong;
 * head drift only needs an acknowledgement.
 */
export function deriveRevisionPosture(
  meta: Pick<PrSummary, "headSha" | "baseSha">,
  timeline: DbTimelineSelection | undefined,
  renderedHead: string | undefined,
): RevisionPosture {
  const selectedHeadIsCurrent =
    timeline !== undefined && timeline.selected.headSha === meta.headSha;
  const selectedBaseIsCurrent =
    timeline !== undefined &&
    (meta.baseSha === undefined || timeline.selected.baseSha === meta.baseSha);
  const staleHead =
    renderedHead !== undefined &&
    meta.headSha !== undefined &&
    meta.headSha !== renderedHead;
  const newerRevisionSelectable =
    timeline === undefined ||
    timeline.selectedIndex < timeline.points.length - 1;
  const baseDrift = selectedHeadIsCurrent && !selectedBaseIsCurrent;

  return {
    baseDrift,
    staleHead,
    newerRevisionSelectable,
  };
}

/** Base drift alone takes every write away. */
export function deriveReadOnlyReason(
  t: TFunction,
  posture: Pick<RevisionPosture, "baseDrift">,
): ReadOnlyReason | undefined {
  if (posture.baseDrift) {
    return { reason: t("brief.baseDriftReason") };
  }
  return undefined;
}

/** The demo build keeps the review session in the tab and posts nothing to GitHub. */
export function derivePostingDisabledReason(
  t: TFunction,
  demoBuild: boolean,
): ReadOnlyReason | undefined {
  if (!demoBuild) {
    return undefined;
  }
  return { reason: t("brief.demoPostingReason") };
}

/** Full-span identity: duplicate-head revisions differ only by base. */
export function deriveSelectedSpanKey(
  timeline: DbTimelineSelection | undefined,
): string | undefined {
  if (timeline === undefined) {
    return undefined;
  }
  const { baseSha, headSha } = timeline.selected;

  return `${baseSha}${SPAN_SEPARATOR}${headSha}`;
}

/** The rev the URL should carry; a degraded request is left as the reviewer followed it. */
export function readPinnedRev(
  timeline: DbTimelineSelection | undefined,
): number | undefined {
  if (timeline === undefined || timeline.degraded) {
    return undefined;
  }

  return timeline.selected.headIndex;
}

/** A bare or legacy-span link is rewritten to its rev. */
export function shouldPinRev(
  search: Pick<PrSearchChange, "rev" | "head" | "base">,
  pinnedRev: number | undefined,
): boolean {
  if (pinnedRev === undefined) {
    return false;
  }
  const legacySpan = search.head !== undefined || search.base !== undefined;
  const rewrites = search.rev !== pinnedRev || legacySpan;

  return rewrites;
}

/** A string, so an equal timeline from a later poll keeps the jump's identity. */
export function buildRevisionSpansKey(
  timeline: DbTimelineSelection | undefined,
): string | undefined {
  if (timeline === undefined) {
    return undefined;
  }

  return timeline.points
    .map(
      (point) => `${point.headSha}${SPAN_SEPARATOR}${String(point.headIndex)}`,
    )
    .join(SPANS_SEPARATOR);
}

/** Hex SHAs and integers cannot collide with the separators. */
export function parseRevisionSpansKey(key: string): RevisionSpan[] {
  return key.split(SPANS_SEPARATOR).map((line) => {
    const [headSha = "", headIndex = ""] = line.split(SPAN_SEPARATOR);

    return { headSha, headIndex: Number(headIndex) };
  });
}

/**
 * Duplicate heads: the highest-index row wins, matching the backend's
 * current-entry choice for the same ambiguity.
 */
export function findJumpRevision(
  spans: readonly RevisionSpan[],
  anchorSha: string,
): number | undefined {
  return spans.findLast((span) => span.headSha === anchorSha)?.headIndex;
}

type RenderRouteState = Extract<BriefRouteState, { kind: "render" }>;

/** Whether `rendered` is the brief `handOff` waited for: its pull request, and its head when the wait named one. */
function isAwaitedBrief(
  handOff: BriefHandOff,
  { repoId, prNumber }: BriefHandOffInput,
  rendered: RenderRouteState,
): boolean {
  if (handOff.repoId !== repoId || handOff.prNumber !== prNumber) {
    return false;
  }
  const awaited = handOff.wait.span;
  return awaited === undefined || awaited.head === rendered.span.head;
}

/**
 * The hand-off the page is in, if any: a wait starts one, and it stands until
 * the wait ends another way or a brief its wait was not for is shown. The
 * route keeps the page mounted across pull requests and revisions.
 */
export function selectBriefHandOff(
  input: BriefHandOffInput,
  handOff: BriefHandOff | undefined,
): BriefHandOff | undefined {
  const { repoId, prNumber, state } = input;
  if (state.kind === "waiting") {
    return handOff?.wait === state
      ? handOff
      : { repoId, prNumber, wait: state };
  }
  if (state.kind !== "render" || handOff === undefined) {
    return undefined;
  }
  return isAwaitedBrief(handOff, input, state) ? handOff : undefined;
}
