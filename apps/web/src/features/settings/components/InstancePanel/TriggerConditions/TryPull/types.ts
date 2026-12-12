import type { ValueOf } from "types";

import type { TriedPull } from "../../../../types";

/** One pull request's button: its number, with enough of its repository to tell it from the others listed. */
export interface PullButtonView {
  /** The repository id and the number, unique in the list. */
  readonly key: string;
  readonly repoId: string;
  readonly prNumber: number;
  readonly label: string;
  /** Its title, when an event filled one. */
  readonly title: string | undefined;
}

/** Why the draft cannot be tried as it stands. */
export const TrialBlocks = {
  /** The save's check refuses it, so the try would be refused too. */
  FAULTY: "faulty",
  /** Its JSON runs past what the try's query takes. */
  TOO_LONG: "too-long",
} as const;
export type TrialBlock = ValueOf<typeof TrialBlocks>;

/** What the try area says under the buttons: nothing yet, a line, or the pull request's verdict. */
export interface TrialReport {
  /** A try in flight, one that failed, or one the draft has moved on from. */
  readonly status: string | undefined;
  /** The pull request tried and what a push to it would do now. */
  readonly result: TrialResult | undefined;
}

export interface TrialResult {
  readonly label: string;
  readonly title: string | undefined;
  readonly verdict: string;
}

/** Where one try stands, as the area under the buttons reads it. */
export interface TrialStanding {
  /** The try matches the draft on the page. */
  readonly current: boolean;
  readonly fetching: boolean;
  readonly error: unknown;
  readonly answer: TriedPull | undefined;
}
