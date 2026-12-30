import {
  CommitStatusStates,
  type ReportedCheckRun,
  type ReportedCommitStatus,
} from "github";
import { ReviewBots, type ReviewBot } from "types/trigger-conditions";
import type { Mutable } from "types/utils";

import { STATUS_OUTCOMES, readRunOutcome } from "./ci";
import { REVIEW_BOT_ACCOUNTS } from "./consts";
import { CheckOutcomes, type ReviewBotAccount } from "./types";

/** What one webhook delivery reports, read by the rules the check itself uses. */
export interface ReportedCheck {
  readonly name: string;
  readonly passed: boolean;
  /** The review bot whose work ended, told by its App or account, never by a name. */
  readonly finishedBot?: ReviewBot;
}

function findBot(
  isBotAccount: (account: ReviewBotAccount) => boolean,
): ReviewBot | undefined {
  return Object.values(ReviewBots).find((bot) =>
    isBotAccount(REVIEW_BOT_ACCOUNTS[bot]),
  );
}

export function readReportedRun(run: ReportedCheckRun): ReportedCheck {
  const reported: Mutable<ReportedCheck> = {
    name: run.name,
    passed: readRunOutcome(run) === CheckOutcomes.PASSED,
  };
  const { appId } = run;
  const canNameBot = run.completed && appId !== undefined;
  const bot = canNameBot
    ? findBot((account) => account.appId === appId)
    : undefined;
  if (bot !== undefined) {
    reported.finishedBot = bot;
  }
  return reported;
}

export function readReportedStatus(
  status: ReportedCommitStatus,
): ReportedCheck {
  const reported: Mutable<ReportedCheck> = {
    name: status.context,
    passed: STATUS_OUTCOMES[status.state] === CheckOutcomes.PASSED,
  };
  const ended = status.state !== CommitStatusStates.PENDING;
  const bot = ended
    ? findBot((account) => account.userId === status.creatorId)
    : undefined;
  if (bot !== undefined) {
    reported.finishedBot = bot;
  }
  return reported;
}
