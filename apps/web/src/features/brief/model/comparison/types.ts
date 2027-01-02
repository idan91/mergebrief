import type { HighlightSelection } from "brief-core/highlights";
import type { StoredRevisionNarrative } from "brief-core/artifact";
import type { ValueOf } from "types/utils";

import type { Brief, ComparisonMarks } from "../types";
import type { UseQueryOptions } from "@tanstack/react-query";

/**
 * @description The **Compare** control. Canonical values match the marks artifact's `baselineLabel` for `previous-brief`;
 * `last-review` is the user-facing name for the `checkpoint` baseline.
 */
export const CompareParams = {
  PREVIOUS_BRIEF: "previous-brief",
  LAST_REVIEW: "last-review",
  OFF: "off",
} as const;
export type CompareParam = ValueOf<typeof CompareParams>;

/**
 * Where the screen's comparison data comes from: each route supplies one.
 * Availability is slot presence; marks, narrative and delta fetch through
 * the slot descriptors. Absent offers no baseline.
 */
export interface BriefComparisonPlan {
  readonly previousBrief?: {
    readonly unchanged?: boolean;
    readonly baseline?: string | number;
    readonly highlightSpan?: HighlightSelection | undefined;
    readonly marks: UseQueryOptions<ComparisonMarks>;
    /** Present when a narrative artifact exists to fetch (may be a skip stub). */
    readonly narrative?: UseQueryOptions<StoredRevisionNarrative>;
    /** Live raw span diff baseline → head (Changes Only "Show raw diff"). */
    readonly rawDiff?: UseQueryOptions<string>;
  };
  /** The personal checkpoint comparison, offered iff marks exist. */
  readonly lastReview?: {
    readonly baseline?: string | number;
    readonly highlightSpan?: HighlightSelection | undefined;
    readonly marks: UseQueryOptions<ComparisonMarks>;
    /** Absent = marks-only tier: the worker skipped the delta core. */
    readonly delta?: UseQueryOptions<Brief>;
    /** The span was too large to summarize, so no delta will come. */
    readonly deltaSkipped?: true;
    /** The PR's own change did not move since the checkpoint, so no delta is owed. */
    readonly deltaUnchanged?: true;
    /** Live raw span diff checkpoint → head. */
    readonly rawDiff?: UseQueryOptions<string>;
  };
}
