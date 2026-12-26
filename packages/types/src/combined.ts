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
}

export interface CombinedOutcome {
  readonly id: string;
  readonly title: string;
  readonly explanation: string;
  readonly table?: readonly (readonly string[])[];
  readonly first: CombinedPassage;
  readonly related: readonly CombinedPassage[];
  readonly gaps: readonly string[];
}

export interface CombinedAnswer {
  readonly lead: string;
  readonly outcomes: readonly CombinedOutcome[];
}
