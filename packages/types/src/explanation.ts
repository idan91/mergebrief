import type { DiffSide } from "./comments";
import type { ValueOf } from "./utils";

export const ExplanationModels = { ASTRA: "gpt-6.3-astra" } as const;

export const ExplanationRequestDispositions = {
  QUEUED: "queued",
  JOINED: "joined",
  REUSED: "reused",
} as const;
export type ExplanationRequestDisposition = ValueOf<
  typeof ExplanationRequestDispositions
>;

export const ExplanationAttemptStates = {
  WAITING: "waiting",
  DISPATCHING: "dispatching",
  VALIDATING: "validating",
  COMPLETED: "completed",
  FAILED: "failed",
  UNCERTAIN: "uncertain",
  LIMITED: "limited",
  SUPERSEDED: "superseded",
} as const;
export type ExplanationAttemptState = ValueOf<typeof ExplanationAttemptStates>;

export const PassageKinds = {
  CODE: "code",
  TEST: "test",
  DOCUMENTATION: "documentation",
  COMMENT: "comment",
} as const;
export type PassageKind = ValueOf<typeof PassageKinds>;

export const ExplanationVisualKinds = {
  COMPARISON: "comparison",
  CASES: "cases",
  PICTURES: "pictures",
  RESULTS: "results",
  STEPS: "steps",
  TABLE: "table",
} as const;
export type ExplanationVisualKind = ValueOf<typeof ExplanationVisualKinds>;

export const ExplanationVisualChanges = {
  ADDED: "added",
  REMOVED: "removed",
  CHANGED: "changed",
} as const;
export type ExplanationVisualChange = ValueOf<typeof ExplanationVisualChanges>;

export const ExplanationChangeTypes = {
  BUG_FIX: "bug-fix",
  FEATURE: "feature",
  REFACTOR: "refactor",
  DOCUMENTATION: "documentation",
  CHORE: "chore",
} as const;
export type ExplanationChangeType = ValueOf<typeof ExplanationChangeTypes>;

export interface ExplanationPassage {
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

interface CaptionedVisual<Kind extends ExplanationVisualKind> {
  readonly kind: Kind;
  /** The setup every row or step of the visual shares. */
  readonly caption: string;
}

export interface ComparisonEntry {
  readonly text: string;
  readonly change?: ExplanationVisualChange;
}

/** What changed. */
export interface ComparisonVisual extends CaptionedVisual<
  typeof ExplanationVisualKinds.COMPARISON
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
  typeof ExplanationVisualKinds.CASES
> {
  readonly rows: readonly VisualCase[];
}

export interface VisualResult {
  readonly label: string;
  readonly result: string;
}

/** What happens in each case. */
export interface ResultsVisual extends CaptionedVisual<
  typeof ExplanationVisualKinds.RESULTS
> {
  readonly rows: readonly VisualResult[];
}

export interface VisualStep {
  readonly label: string;
  readonly detail?: string;
}

/** What order things happen in. */
export interface StepsVisual extends CaptionedVisual<
  typeof ExplanationVisualKinds.STEPS
> {
  readonly steps: readonly VisualStep[];
}

/** What differs between choices, side by side. Every row holds one cell per column. */
export interface TableVisual extends CaptionedVisual<
  typeof ExplanationVisualKinds.TABLE
> {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** The author's own pictures of a screen. Each names an image of the description by its Media key. */
export interface PicturesVisual extends CaptionedVisual<
  typeof ExplanationVisualKinds.PICTURES
> {
  readonly before?: string;
  readonly after: string;
}

export type ExplanationVisual =
  | ComparisonVisual
  | CasesVisual
  | PicturesVisual
  | ResultsVisual
  | StepsVisual
  | TableVisual;

export interface FlowNode {
  readonly label: string;
  readonly detail?: string;
  /** Absent on a step the change leaves alone. */
  readonly change?: ExplanationVisualChange;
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
export interface ExplanationFlow {
  readonly caption: string;
  readonly paths: readonly FlowPath[];
}

export interface ExplanationOutcome {
  readonly id: string;
  readonly title: string;
  readonly explanation: string;
  /** One sentence on how the code does it. */
  readonly how?: string;
  readonly visual?: ExplanationVisual;
  readonly first: ExplanationPassage;
  readonly related: readonly ExplanationPassage[];
  readonly gaps: readonly string[];
  /** The place of its section, from one. */
  readonly section?: number;
}

/** The one thing a reviewer should confirm before the rest. */
export interface ExplanationCheck {
  readonly text: string;
  /** The outcome it is about, when that outcome was kept. */
  readonly outcomeId?: string;
}

/** A product term the answer uses, with its meaning in one line. */
export interface ExplanationTerm {
  readonly term: string;
  readonly meaning: string;
}

/** A change worth one line, below the outcomes. */
export interface ExplanationSmallerChange {
  readonly title: string;
  readonly text: string;
  readonly passage: ExplanationPassage;
  /** The place of its section, from one. */
  readonly section?: number;
}

/** One area of the product in an answer written in parts. */
export interface ExplanationSection {
  readonly title: string;
  /** What changes in the area, in a sentence or two. */
  readonly text: string;
}

export interface ExplanationAnswer {
  readonly headline: string;
  /** Only answers saved before `area` and `why` have text here. */
  readonly summary: string;
  readonly type?: ExplanationChangeType;
  /** The product area's name and what it is, for someone who has never seen it. */
  readonly area?: string;
  /** Why the change was made, when the pull request or its ticket says so. */
  readonly why?: string;
  readonly check?: ExplanationCheck;
  readonly terms?: readonly ExplanationTerm[];
  readonly flow?: ExplanationFlow;
  readonly outcomes: readonly ExplanationOutcome[];
  readonly smaller?: readonly ExplanationSmallerChange[];
  /** Only an answer written in parts has them, and then every change names its own. */
  readonly sections?: readonly ExplanationSection[];
  /** The titles of the change groups whose part of the answer could not be written. */
  readonly unexplained?: readonly string[];
  /** Changes left out because no code passage of theirs could be verified. */
  readonly omitted?: number;
  /** The paths of the files whose contents the explanation did not read: generated, too large, or in a part that failed. */
  readonly shortened?: readonly string[];
}
