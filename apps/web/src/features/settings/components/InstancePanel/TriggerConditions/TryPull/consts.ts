import {
  TriggerConditionsTryOutcomes,
  type TriggerConditionsTryOutcome,
} from "contract";
import type { TranslationKey } from "i18n";

import { UnknownValues, type UnknownValue } from "@web/utils/open-enum/types";
import { TrialBlocks, type TrialBlock } from "./types";

export const OUTCOME_KEYS = {
  [TriggerConditionsTryOutcomes.MET]:
    "instance.triggerConditions.try.outcome.met",
  [TriggerConditionsTryOutcomes.HELD]:
    "instance.triggerConditions.try.outcome.held",
  [UnknownValues.UNKNOWN]: "instance.triggerConditions.try.outcome.unknown",
} as const satisfies Record<
  TriggerConditionsTryOutcome | UnknownValue,
  TranslationKey
>;

export const BLOCK_KEYS = {
  [TrialBlocks.FAULTY]: "instance.triggerConditions.try.blocked.faulty",
  [TrialBlocks.TOO_LONG]: "instance.triggerConditions.try.blocked.tooLong",
} as const satisfies Record<TrialBlock, TranslationKey>;

/** Joins the reasons one held row gives, CI's one per state among them. */
export const REASON_SEPARATOR = "; ";
