import type { DiffSide } from "./comments";
import type { ValueOf } from "./utils";

export const CombinedModels = { ASTRA: "gpt-6.3-astra" } as const;

export const CombinedRequestDispositions = {
  QUEUED: "queued",
  JOINED: "joined",
  REUSED: "reused",
} as const;
export type CombinedRequestDisposition = ValueOf<
  typeof CombinedRequestDispositions
>;

export const CombinedAttemptStates = {
  WAITING: "waiting",
  DISPATCHING: "dispatching",
  VALIDATING: "validating",
  COMPLETED: "completed",
  FAILED: "failed",
  UNCERTAIN: "uncertain",
  LIMITED: "limited",
  SUPERSEDED: "superseded",
} as const;
export type CombinedAttemptState = ValueOf<typeof CombinedAttemptStates>;

export const PassageKinds = {
  CODE: "code",
  TEST: "test",
  DOCUMENTATION: "documentation",
  COMMENT: "comment",
} as const;
export type PassageKind = ValueOf<typeof PassageKinds>;

export const CombinedVisualKinds = {
  COMPARISON: "comparison",
  CASES: "cases",
  PICTURES: "pictures",
  RESULTS: "results",
  STATES: "states",
  STEPS: "steps",
  TABLE: "table",
} as const;
export type CombinedVisualKind = ValueOf<typeof CombinedVisualKinds>;

export const CombinedVisualChanges = {
  ADDED: "added",
  REMOVED: "removed",
  CHANGED: "changed",
} as const;
export type CombinedVisualChange = ValueOf<typeof CombinedVisualChanges>;

export const CombinedChangeTypes = {
  BUG_FIX: "bug-fix",
  FEATURE: "feature",
  REFACTOR: "refactor",
  DOCUMENTATION: "documentation",
  CHORE: "chore",
} as const;
export type CombinedChangeType = ValueOf<typeof CombinedChangeTypes>;

export interface CombinedPassage {
  readonly kind: PassageKind;
  readonly path: string;
  readonly ref: string;
  readonly side: DiffSide;
  readonly hunk: number;
  readonly startId: number;
  readonly endId: number;
  readonly startLine: number;
  readonly endLine: number;
  readonly lines: readonly string[];
  /** A few words naming the link to this passage. */
  readonly label?: string;
}

interface CaptionedVisual<Kind extends CombinedVisualKind> {
  readonly kind: Kind;
  /** The setup every row or step of the visual shares. */
  readonly caption: string;
}

export interface ComparisonEntry {
  readonly text: string;
  readonly change?: CombinedVisualChange;
}

/** What changed. */
export interface ComparisonVisual extends CaptionedVisual<
  typeof CombinedVisualKinds.COMPARISON
> {
  readonly before: readonly ComparisonEntry[];
  readonly after: readonly ComparisonEntry[];
}

export interface VisualCase {
  readonly label: string;
  readonly before: string;
  /** The same text as `before` in a case the change leaves alone. */
  readonly after: string;
}

/** What each case did before, and what it does now. */
export interface CasesVisual extends CaptionedVisual<
  typeof CombinedVisualKinds.CASES
> {
  readonly rows: readonly VisualCase[];
}

export interface VisualResult {
  readonly label: string;
  readonly result: string;
}

/** What happens in each case. */
export interface ResultsVisual extends CaptionedVisual<
  typeof CombinedVisualKinds.RESULTS
> {
  readonly rows: readonly VisualResult[];
}

export interface VisualState {
  readonly label: string;
  readonly rows: readonly VisualResult[];
  readonly note?: string;
}

/** What differs between choices, one shown at a time. */
export interface StatesVisual extends CaptionedVisual<
  typeof CombinedVisualKinds.STATES
> {
  readonly states: readonly VisualState[];
}

export interface VisualStep {
  readonly label: string;
  readonly detail?: string;
}

/** What order things happen in. */
export interface StepsVisual extends CaptionedVisual<
  typeof CombinedVisualKinds.STEPS
> {
  readonly steps: readonly VisualStep[];
}

/** A small matrix. Every row holds one cell per column. */
export interface TableVisual extends CaptionedVisual<
  typeof CombinedVisualKinds.TABLE
> {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** The author's own pictures of a screen. Each names an image of the description by its Media key. */
export interface PicturesVisual extends CaptionedVisual<
  typeof CombinedVisualKinds.PICTURES
> {
  readonly before?: string;
  readonly after: string;
}

export type CombinedVisual =
  | ComparisonVisual
  | CasesVisual
  | PicturesVisual
  | ResultsVisual
  | StatesVisual
  | StepsVisual
  | TableVisual;

export interface FlowNode {
  readonly label: string;
  readonly detail?: string;
  /** Absent on a step the change leaves alone. */
  readonly change?: CombinedVisualChange;
}

/** Where a path goes instead when `when` holds. */
export interface FlowBranch {
  readonly when: string;
  readonly steps: readonly FlowNode[];
}

export interface FlowStep extends FlowNode {
  readonly branch?: FlowBranch;
}

export interface FlowPath {
  /** Tells two paths apart, such as before and after. */
  readonly name?: string;
  readonly steps: readonly FlowStep[];
}

/** How the changed parts of a system connect, in the order they run. */
export interface CombinedFlow {
  readonly caption: string;
  readonly paths: readonly FlowPath[];
}

export interface CombinedOutcome {
  readonly id: string;
  readonly title: string;
  readonly explanation: string;
  /** One sentence on how the code does it. */
  readonly how?: string;
  readonly visual?: CombinedVisual;
  readonly first: CombinedPassage;
  readonly related: readonly CombinedPassage[];
  readonly gaps: readonly string[];
}

/** The one thing a reviewer should confirm before the rest. */
export interface CombinedCheck {
  readonly text: string;
  /** The outcome it is about, when that outcome was kept. */
  readonly outcomeId?: string;
}

/** A product term the answer uses, with its meaning in one line. */
export interface CombinedTerm {
  readonly term: string;
  readonly meaning: string;
}

/** A change worth one line, below the outcomes. */
export interface CombinedSmallerChange {
  readonly title: string;
  readonly text: string;
  readonly passage: CombinedPassage;
}

export interface CombinedAnswer {
  readonly headline: string;
  /** Only answers saved before `area` and `why` have text here. */
  readonly summary: string;
  readonly type?: CombinedChangeType;
  /** The product area's name and what it is, for someone who has never seen it. */
  readonly area?: string;
  /** Why the change was made, when the pull request or its ticket says so. */
  readonly why?: string;
  readonly check?: CombinedCheck;
  readonly terms?: readonly CombinedTerm[];
  readonly flow?: CombinedFlow;
  readonly outcomes: readonly CombinedOutcome[];
  readonly smaller?: readonly CombinedSmallerChange[];
  /** Changes left out because no code passage of theirs could be verified. */
  readonly omitted?: number;
  /** The paths of the generated files whose contents the explanation did not read. */
  readonly shortened?: readonly string[];
}
