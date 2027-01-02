import type { AnyGroupMember } from "i18n";
import type {
  BotVerdict,
  UnmetBot,
  UnmetConditionKinds,
  UnmetPlainCondition,
} from "types/trigger-conditions";

import type { UnknownValue } from "@web/utils/open-enum/types";

/** A bot item as this bundle reads it: the verdict is never shown, so one it predates reads `unknown`. */
export interface HeldBot extends Omit<UnmetBot, "verdict"> {
  readonly verdict: BotVerdict | UnknownValue;
}

export type HeldPlainCondition =
  | Exclude<UnmetPlainCondition, UnmetBot>
  | HeldBot;

/** One configured condition's unmet items, shown as one line with one owner. */
export type HeldConditionMember = AnyGroupMember<HeldPlainCondition>;

/** An `any` group with the members this bundle reads. */
export interface HeldAnyGroup {
  readonly kind: typeof UnmetConditionKinds.ANY;
  readonly conditions: readonly HeldPlainCondition[];
}

export type HeldCondition = HeldPlainCondition | HeldAnyGroup;

export interface HeldConditionSplit {
  /** Clears by itself: a bot or CI still working. */
  readonly waits: readonly HeldCondition[];
  /** Needs someone to act before the head generates by itself. */
  readonly needs: readonly HeldCondition[];
}
