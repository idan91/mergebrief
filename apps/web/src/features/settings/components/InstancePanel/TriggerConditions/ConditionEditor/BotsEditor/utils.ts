import type { TFunction } from "i18next";
import { ReviewBotNames } from "i18n";
import {
  BotVerdicts,
  ReviewBots,
  type BotVerdict,
  type ReviewBot,
} from "types";

import type { SegmentedOption } from "@web/components/SegmentedControl";
import { VERDICT_NAME_KEYS, VERDICT_ORDER } from "../../consts";
import type { ConditionValues } from "../../types";
import { BOT_OFF } from "./consts";

export type BotChoice = BotVerdict | typeof BOT_OFF;

/** Why a bot cannot give a verdict, in the words of the save's own check; undefined where it can. */
function explainUnavailable(
  t: TFunction,
  bot: ReviewBot,
  verdict: BotVerdict,
): string | undefined {
  const name = ReviewBotNames[bot];
  const approves = bot !== ReviewBots.CLAUDE && bot !== ReviewBots.COPILOT;
  if (verdict === BotVerdicts.APPROVED && !approves) {
    return t("instance.triggerConditions.editor.botNeverApproves", {
      bot: name,
    });
  }
  if (verdict === BotVerdicts.CLEAN && bot !== ReviewBots.CLAUDE) {
    const claude = ReviewBotNames[ReviewBots.CLAUDE];
    return t("instance.triggerConditions.editor.botOnlyClean", { bot: claude });
  }
  return undefined;
}

/** One bot's choices: Off, then each verdict, those it never gives offered as unavailable with the reason. */
export function listBotChoices(
  t: TFunction,
  bot: ReviewBot,
): SegmentedOption<BotChoice>[] {
  const off: SegmentedOption<BotChoice> = {
    value: BOT_OFF,
    label: t("instance.triggerConditions.editor.botOff"),
  };
  const verdicts = VERDICT_ORDER.map((verdict) => ({
    value: verdict,
    label: t(VERDICT_NAME_KEYS[verdict]),
    unavailableReason: explainUnavailable(t, bot, verdict),
  }));
  return [off, ...verdicts];
}

/** The bots with one bot's choice written in; Off takes it out. */
export function chooseBotVerdict(
  bots: ConditionValues["bots"],
  bot: ReviewBot,
  choice: BotChoice,
): ConditionValues["bots"] {
  const { [bot]: _replaced, ...rest } = bots;
  return choice === BOT_OFF ? rest : { ...rest, [bot]: choice };
}
