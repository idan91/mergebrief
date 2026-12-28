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

export const SavedItemTargetKinds = {
  OUTCOME: "outcome",
  QUESTION: "question",
} as const;
export type SavedItemTargetKind = ValueOf<typeof SavedItemTargetKinds>;

export interface SavedItemRevision {
  readonly baseSha: string;
  readonly headSha: string;
  readonly headIndex: number;
}

export interface SavedItemTarget {
  readonly kind: SavedItemTargetKind;
  readonly id: string;
}

export interface SavedItemPlacement {
  readonly revision: SavedItemRevision;
  readonly target: SavedItemTarget;
  /** Exact source references, never source excerpts. */
  readonly evidence: readonly string[];
  readonly assumptions: readonly string[];
}

export interface SavedItemAttribution {
  readonly checker?: string;
  readonly decisionMaker?: string;
  readonly recorder?: string;
}

export interface SavedItemDecision {
  readonly wording?: string;
  readonly attribution?: SavedItemAttribution;
}

export const SavedItemStatuses = {
  ORIGINAL: "original",
  PROVISIONAL: "provisional",
  VERIFIED: "verified",
  PREMISE_CHANGED: "premise-changed",
} as const;
export type SavedItemStatus = ValueOf<typeof SavedItemStatuses>;

export interface SavedItem extends SavedItemDecision {
  readonly status: SavedItemStatus;
  readonly lastVerified: SavedItemPlacement;
  readonly id: string;
  readonly version: number;
  readonly original: SavedItemPlacement;
  readonly decidedAtRevision: SavedItemRevision;
}
