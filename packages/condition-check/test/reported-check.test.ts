import { CheckRunConclusions, CommitStatusStates } from "github";
import { ReviewBots } from "types/trigger-conditions";
import { describe, expect, it } from "vitest";
import { REVIEW_BOT_ACCOUNTS } from "../src/consts";
import { readReportedRun, readReportedStatus } from "../src/reported-check";

const CODERABBIT = REVIEW_BOT_ACCOUNTS[ReviewBots.CODERABBIT];
const OTHER_ACCOUNT_ID = 9n;

describe("readReportedRun", () => {
  it.each([
    [CheckRunConclusions.SUCCESS, true],
    [CheckRunConclusions.NEUTRAL, true],
    [CheckRunConclusions.SKIPPED, true],
    [CheckRunConclusions.FAILURE, false],
    [CheckRunConclusions.CANCELLED, false],
    [CheckRunConclusions.TIMED_OUT, false],
    ["a-conclusion-github-adds-later", false],
  ])("reads a run that concluded %s as passed: %s", (conclusion, passed) => {
    expect(
      readReportedRun({ name: "build", completed: true, conclusion }),
    ).toEqual({ name: "build", passed });
  });

  it("reads an unfinished run as not passed and no bot as finished", () => {
    expect(
      readReportedRun({
        name: "CodeRabbit",
        completed: false,
        appId: CODERABBIT.appId ?? OTHER_ACCOUNT_ID,
      }),
    ).toEqual({ name: "CodeRabbit", passed: false });
  });

  it("names the bot by its App, whatever the outcome", () => {
    expect(
      readReportedRun({
        name: "review",
        completed: true,
        conclusion: CheckRunConclusions.FAILURE,
        appId: CODERABBIT.appId ?? OTHER_ACCOUNT_ID,
      }),
    ).toEqual({
      name: "review",
      passed: false,
      finishedBot: ReviewBots.CODERABBIT,
    });
  });

  it("names no bot for another App's run under the bot's name", () => {
    expect(
      readReportedRun({
        name: "CodeRabbit",
        completed: true,
        conclusion: CheckRunConclusions.SUCCESS,
        appId: OTHER_ACCOUNT_ID,
      }),
    ).toEqual({ name: "CodeRabbit", passed: true });
  });

  it("names no bot for a run without an App, though Copilot has none", () => {
    expect(
      readReportedRun({
        name: "copilot",
        completed: true,
        conclusion: CheckRunConclusions.SUCCESS,
      }),
    ).toEqual({ name: "copilot", passed: true });
  });
});

describe("readReportedStatus", () => {
  it.each([
    [CommitStatusStates.SUCCESS, true],
    [CommitStatusStates.PENDING, false],
    [CommitStatusStates.FAILURE, false],
    [CommitStatusStates.ERROR, false],
  ])("reads a %s status as passed: %s", (state, passed) => {
    expect(readReportedStatus({ context: "ci/build", state })).toEqual({
      name: "ci/build",
      passed,
    });
  });

  it.each([
    [CommitStatusStates.SUCCESS, ReviewBots.CODERABBIT],
    [CommitStatusStates.FAILURE, ReviewBots.CODERABBIT],
    [CommitStatusStates.PENDING, undefined],
  ])("reads the bot's own %s status as finishing %s", (state, bot) => {
    const reported = readReportedStatus({
      context: "review",
      state,
      creatorId: CODERABBIT.userId,
    });
    expect(reported.finishedBot).toBe(bot);
  });

  it("names no bot for another account's status under the bot's name", () => {
    const reported = readReportedStatus({
      context: "CodeRabbit",
      state: CommitStatusStates.SUCCESS,
      creatorId: OTHER_ACCOUNT_ID,
    });
    expect(reported.finishedBot).toBeUndefined();
  });
});
