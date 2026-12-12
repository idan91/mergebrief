import { BotVerdicts, ReviewBots } from "types";
import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import { BOT_OFF } from "./consts";
import { chooseBotVerdict, listBotChoices } from "./utils";

const t = appI18n.t;

function listUnavailable(bot: (typeof ReviewBots)[keyof typeof ReviewBots]) {
  return listBotChoices(t, bot).flatMap((option) =>
    option.unavailableReason === undefined
      ? []
      : [[option.value, option.unavailableReason]],
  );
}

describe("listBotChoices", () => {
  it("offers Off and each verdict, Clean only to Claude Code Review", () => {
    expect(listUnavailable(ReviewBots.CODERABBIT)).toEqual([
      [BotVerdicts.CLEAN, "Only Claude Code Review reports clean."],
    ]);
    expect(listBotChoices(t, ReviewBots.CODERABBIT)[0]?.value).toBe(BOT_OFF);
  });

  it("never offers Approved to Claude Code Review or Copilot", () => {
    expect(listUnavailable(ReviewBots.CLAUDE)).toEqual([
      [
        BotVerdicts.APPROVED,
        "Claude Code Review never approves a pull request.",
      ],
    ]);
    expect(listUnavailable(ReviewBots.COPILOT)).toEqual([
      [BotVerdicts.APPROVED, "Copilot never approves a pull request."],
      [BotVerdicts.CLEAN, "Only Claude Code Review reports clean."],
    ]);
  });
});

describe("chooseBotVerdict", () => {
  it("writes a verdict in and takes a bot out on Off", () => {
    const bots = chooseBotVerdict(
      {},
      ReviewBots.GREPTILE,
      BotVerdicts.FINISHED,
    );

    expect(bots).toEqual({ [ReviewBots.GREPTILE]: BotVerdicts.FINISHED });
    expect(chooseBotVerdict(bots, ReviewBots.GREPTILE, BOT_OFF)).toEqual({});
  });
});
