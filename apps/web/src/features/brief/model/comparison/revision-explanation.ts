import type {
  RevisionNarrative,
  RevisionNarrativeSkipReason,
  RevisionEffect,
} from "brief-core/types";
import type { Brief } from "../types";
import { CompareParams, type CompareParam } from "./types";

export interface RevisionSource {
  narrative: RevisionNarrative | null;
  delta: Brief | null;
  skipReason: RevisionNarrativeSkipReason | null;
  deltaSkipped?: boolean;
  narrativeUnchanged?: boolean;
  deltaUnchanged?: boolean;
  revisionPending?: boolean;
}

export interface RevisionPresentation {
  title:
    | "brief.changes.eyebrowPreviousBrief"
    | "brief.changes.eyebrowLastReview";
  lead: string;
  effects: RevisionEffect[];
  delta: Brief | null;
  narrative: RevisionNarrative | null;
  baseline: number | string | undefined;
  head: number | undefined;
  message?:
    | "brief.changes.unchangedSinceReviewLead"
    | "brief.changes.unchangedSincePreviousLead"
    | "brief.changes.noRevisionSummaryTooLarge"
    | "brief.changes.noRevisionSummaryDisabled"
    | "brief.changes.changesSummaryTooLargeLead"
    | "brief.changes.changesSummaryUnavailableLead"
    | "brief.changes.revisionSummaryUnavailableLead"
    | "brief.changes.loadingRevision";
}

export function projectRevision(
  compare: CompareParam,
  source: RevisionSource,
): RevisionPresentation | undefined {
  if (compare === CompareParams.OFF) {
    return undefined;
  }
  const checkpoint = compare === CompareParams.LAST_REVIEW;
  const delta = checkpoint ? source.delta : null;
  const narrative = checkpoint ? null : source.narrative;
  const view: RevisionPresentation = {
    title: checkpoint
      ? "brief.changes.eyebrowLastReview"
      : "brief.changes.eyebrowPreviousBrief",
    lead: delta?.summary ?? narrative?.overview ?? "",
    effects: delta?.effects ?? narrative?.effects ?? [],
    delta,
    narrative,
    baseline:
      delta?.baselineIndex ??
      delta?.baselineSha?.slice(0, 8) ??
      narrative?.prevIndex,
    head: delta?.headIndex ?? narrative?.headIndex,
  };
  if (view.lead) {
    return view;
  }
  if (source.revisionPending) {
    view.message = "brief.changes.loadingRevision";
  } else if (checkpoint) {
    if (source.deltaUnchanged) {
      view.message = "brief.changes.unchangedSinceReviewLead";
    } else if (source.deltaSkipped) {
      view.message = "brief.changes.changesSummaryTooLargeLead";
    } else {
      view.message = "brief.changes.changesSummaryUnavailableLead";
    }
  } else if (source.narrativeUnchanged) {
    view.message = "brief.changes.unchangedSincePreviousLead";
  } else if (source.skipReason) {
    view.message =
      source.skipReason === "span too large"
        ? "brief.changes.noRevisionSummaryTooLarge"
        : "brief.changes.noRevisionSummaryDisabled";
  } else {
    view.message = "brief.changes.revisionSummaryUnavailableLead";
  }
  return view;
}
