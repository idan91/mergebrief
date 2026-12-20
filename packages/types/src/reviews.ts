import type { ValueOf } from "./utils";

/** The provisional submit verdict. */
export const ReviewOutcomes = {
  COMMENT: "comment",
  APPROVE: "approve",
  REQUEST_CHANGES: "request-changes",
} as const;
export type ReviewOutcome = ValueOf<typeof ReviewOutcomes>;

/**
 * Category - the intent of a Change-group: what the model assigns at
 * generation and what a reviewer reclassifies to. Persistence's
 * `test/review-session.test.ts` pins it against the DB CHECK.
 */
export const ChangeGroupCategories = {
  BUGFIX: "bugfix", // correct a defect in existing behavior
  LOGIC_REFACTOR: "logic-refactor", // behavior-preserving restructure of logic
  MOVE_WITH_EDITS: "move-with-edits", // relocation of code with edits inside the move
  LIB_BUMP: "lib-bump", // dependency version change *with* API/behavior impact
  PURE_MOVE: "pure-move", // relocation only, bytes identical, no edits
  NEW_FEATURE: "new-feature", // adds a new capability
  DEPENDENCY_UPDATE: "dependency-update", // dep version bump with no API/behavior impact
  SCHEMA_CHANGE: "schema-change", // data-model / migration change
} as const;
export type ChangeGroupCategory = ValueOf<typeof ChangeGroupCategories>;

export const ReviewPlanChoices = {
  REVISIT: "revisit",
  ENOUGH_FOR_NOW: "enough-for-now",
} as const;
export type ReviewPlanChoice = ValueOf<typeof ReviewPlanChoices>;

export const ReviewPlanTargetKinds = {
  OUTCOME: "outcome",
  QUESTION: "question",
} as const;
export type ReviewPlanTargetKind = ValueOf<typeof ReviewPlanTargetKinds>;

export interface ReviewPlanRevision {
  readonly baseSha: string;
  readonly headSha: string;
  readonly headIndex: number;
}

export interface ReviewPlanTarget {
  readonly kind: ReviewPlanTargetKind;
  readonly id: string;
}

export interface ReviewPlanPlacement {
  readonly revision: ReviewPlanRevision;
  readonly target: ReviewPlanTarget;
  /** Exact source references, never source excerpts. */
  readonly evidence: readonly string[];
  readonly assumptions: readonly string[];
}

export interface ReviewPlanAttribution {
  readonly checker?: string;
  readonly decisionMaker?: string;
  readonly recorder?: string;
}

export interface ReviewPlanDecision {
  readonly choice: ReviewPlanChoice;
  readonly wording?: string;
  readonly attribution?: ReviewPlanAttribution;
}

export const ReviewPlanStatuses = {
  ORIGINAL: "original",
  PROVISIONAL: "provisional",
  VERIFIED: "verified",
  PREMISE_CHANGED: "premise-changed",
} as const;
export type ReviewPlanStatus = ValueOf<typeof ReviewPlanStatuses>;

export interface ReviewPlan extends ReviewPlanDecision {
  readonly status: ReviewPlanStatus;
  readonly lastVerified: ReviewPlanPlacement;
  readonly id: string;
  readonly version: number;
  readonly original: ReviewPlanPlacement;
  readonly decidedAtRevision: ReviewPlanRevision;
}
