// The instance's trigger conditions as an Operator reads and saves them: the
// whole block in the config file's shape. A revision is a decimal string, as
// on the other Instance settings.
import type {
  StoredTriggerConditions,
  TriggerConditionKind,
  UnmetPlainCondition,
} from "types/trigger-conditions";
import type { ValueOf } from "types/utils";
import type { SettingSaveBody } from "./setting-values";

/** `read-trigger-conditions`, and the answer to a save: the stored block, or `null` when none is stored or it is unreadable. */
export interface TriggerConditionsView {
  readonly revision: string;
  readonly value: StoredTriggerConditions | null;
  /** The stored block no longer passes the check a save runs: every push is held until a save replaces it. `value` is `null` then. */
  readonly unreadable: boolean;
}

/** `set-trigger-conditions`: the whole block in the file's shape, or `null` to store none. */
export type SetTriggerConditionsBody =
  SettingSaveBody<StoredTriggerConditions | null>;

/** How many pull requests `list-trigger-condition-pulls` answers, and the longest draft `try-trigger-conditions` takes, for the page to mirror. */
export const TriggerConditionsTryBounds = {
  PULLS: 5,
  /** The `draft` query value's length in characters, its JSON text. */
  DRAFT_MAX_LENGTH: 8192,
} as const;

/** The query keys `try-trigger-conditions` reads: a repository id, a pull request number and the draft as JSON text. */
export const TriggerConditionsTryQueryKeys = {
  REPO_ID: "repoId",
  PR_NUMBER: "prNumber",
  DRAFT: "draft",
} as const;

/** One open pull request a push asked a brief of, to try a draft against. */
export interface TriggerConditionsPullView {
  /** A GitHub repository id, as a decimal string. */
  readonly repoId: string;
  readonly prNumber: number;
  /** `owner/name`; null until an event filled it. */
  readonly repoSlug: string | null;
  /** Null until an event filled it. */
  readonly title: string | null;
  /** When its latest push asked for a brief, ISO 8601. */
  readonly pushedAt: string;
}

/** `list-trigger-condition-pulls`: newest push first. */
export interface TriggerConditionsPullsView {
  readonly pulls: readonly TriggerConditionsPullView[];
}

/** Whether the tried head would generate under the draft, or wait. */
export const TriggerConditionsTryOutcomes = {
  MET: "met",
  HELD: "held",
} as const;
export type TriggerConditionsTryOutcome = ValueOf<
  typeof TriggerConditionsTryOutcomes
>;

/** One condition of the draft, judged on its own against the head. */
export interface TriggerConditionTryView {
  readonly kind: TriggerConditionKind;
  /** It sits in the `any` group, where one member met is enough. */
  readonly inAny: boolean;
  readonly met: boolean;
  /** What it found unmet, as a held push lists it; empty when met. */
  readonly unmet: readonly UnmetPlainCondition[];
}

/** `try-trigger-conditions`: the draft alone, judged on the pull request's head as GitHub reports it now. */
export interface TriggerConditionsTryView {
  readonly headSha: string;
  readonly outcome: TriggerConditionsTryOutcome;
  readonly conditions: readonly TriggerConditionTryView[];
}
