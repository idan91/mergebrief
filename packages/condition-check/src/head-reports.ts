import {
  GitHubApiErrorCodes,
  type CheckRun,
  type CommitStatus,
  type GitHubCall,
  type GitHubCallFailure,
  type PullRequestFile,
  type PullRequestInfo,
  type RequiredStatusCheck,
  type SubmittedReview,
} from "github";
import {
  CiModes,
  type EffectiveTriggerConditions,
} from "generators/trigger-conditions";
import type { ConditionStamps } from "persistence";
import {
  SizeMeasures,
  TriggerConditionKinds,
  type Mutable,
  type Result,
} from "types";

import { REVIEW_BOT_ACCOUNTS } from "./consts";
import type {
  ConditionFacts,
  ConditionReads,
  HeadReports,
  HeadReportsRequest,
} from "./types";
import { isKindConfigured, isReviewBot, listSettings } from "./utils";

const NO_REPORTS: HeadReports = {
  checkRuns: [],
  statuses: [],
  checkRunsForbidden: false,
  statusesForbidden: false,
  reviews: [],
  requiredChecks: [],
};

interface PermittedList<Item> {
  readonly items: readonly Item[];
  readonly forbidden: boolean;
}

/**
 * A bot with an App reports by check run or status. Copilot reports only by
 * review, so a `bots` condition naming it alone reads neither.
 */
function isAppBotConfigured(effective: EffectiveTriggerConditions): boolean {
  return listSettings(effective).some((setting) => {
    if (setting.kind !== TriggerConditionKinds.BOTS) {
      return false;
    }
    const bots = Object.keys(setting.value).filter(isReviewBot);
    return bots.some((bot) => REVIEW_BOT_ACCOUNTS[bot].appId !== undefined);
  });
}

function isRulesetRead(effective: EffectiveTriggerConditions): boolean {
  return listSettings(effective).some(
    (setting) =>
      setting.kind === TriggerConditionKinds.CI &&
      setting.value.mode === CiModes.REQUIRED,
  );
}

/** A pending request or the PR's stamp meets `reviewRequested` without the review list. */
function isReviewListOwed(
  effective: EffectiveTriggerConditions,
  request: HeadReportsRequest,
): boolean {
  const kind = TriggerConditionKinds.REVIEW_REQUESTED;
  if (!isKindConfigured(effective, kind)) {
    return false;
  }
  const pending = request.pendingReviewRequests > 0;
  return request.stamps.reviewRequestedMetAt === undefined && !pending;
}

function answerNothing<Item>(): GitHubCall<Item[]> {
  return Promise.resolve({ ok: true, value: [] });
}

/** A 403 is a permission the installation has not accepted, never a failed read. */
function readPermittedList<Item>(
  result: Result<Item[], GitHubCallFailure>,
): Result<PermittedList<Item>, GitHubCallFailure> {
  if (result.ok) {
    return { ok: true, value: { items: result.value, forbidden: false } };
  }
  if (result.error.code === GitHubApiErrorCodes.FORBIDDEN) {
    return { ok: true, value: { items: [], forbidden: true } };
  }
  return result;
}

/**
 * Only a `bots` or `ci` condition reads the head's check runs and statuses,
 * and `bots` or an unmet `reviewRequested` its reviews, each read once. A
 * refused check-run or status read marks the permission missing; any other
 * failure answers as the first read that failed.
 */
export async function readHeadReports(
  reads: ConditionReads,
  effective: EffectiveTriggerConditions,
  request: HeadReportsRequest,
): Promise<Result<HeadReports, GitHubCallFailure>> {
  const botsSet = isKindConfigured(effective, TriggerConditionKinds.BOTS);
  const ciSet = isKindConfigured(effective, TriggerConditionKinds.CI);
  const readsReviews = botsSet || isReviewListOwed(effective, request);
  if (!readsReviews && !ciSet) {
    return { ok: true, value: NO_REPORTS };
  }

  const { headSha, baseRef } = request;
  const readsRuleset = isRulesetRead(effective) && baseRef !== undefined;
  const readsReports = ciSet || isAppBotConfigured(effective);
  const [runs, statuses, reviews, required] = await Promise.all([
    readsReports ? reads.listCheckRuns(headSha) : answerNothing<CheckRun>(),
    readsReports
      ? reads.listCommitStatuses(headSha)
      : answerNothing<CommitStatus>(),
    readsReviews
      ? reads.listSubmittedReviews()
      : answerNothing<SubmittedReview>(),
    readsRuleset
      ? reads.listRequiredStatusChecks(baseRef)
      : answerNothing<RequiredStatusCheck>(),
  ]);

  const permittedRuns = readPermittedList(runs);
  if (!permittedRuns.ok) {
    return permittedRuns;
  }
  const permittedStatuses = readPermittedList(statuses);
  if (!permittedStatuses.ok) {
    return permittedStatuses;
  }
  if (!reviews.ok) {
    return reviews;
  }
  if (!required.ok) {
    return required;
  }
  const reports: HeadReports = {
    checkRuns: permittedRuns.value.items,
    statuses: permittedStatuses.value.items,
    checkRunsForbidden: permittedRuns.value.forbidden,
    statusesForbidden: permittedStatuses.value.forbidden,
    reviews: reviews.value,
    requiredChecks: required.value,
  };
  return { ok: true, value: reports };
}

function listPreviousPath(file: PullRequestFile): string[] {
  if (file.previousPath === undefined) {
    return [];
  }
  return [file.previousPath];
}

/** The facts a check judges, from the pull request as GitHub answered it now. */
export function buildConditionFacts(
  prInfo: PullRequestInfo,
  stamps: ConditionStamps,
  files: readonly PullRequestFile[] | undefined,
  reports: HeadReports,
): ConditionFacts {
  const changedLines = prInfo.additions + prInfo.deletions;
  const facts: Mutable<ConditionFacts> = {
    draft: prInfo.draft,
    title: prInfo.title,
    headSha: prInfo.headSha,
    repoPrivate: prInfo.repoPrivate,
    labels: prInfo.labels,
    authorLogin: prInfo.authorLogin ?? undefined,
    pendingReviewRequests: prInfo.pendingReviewRequests,
    stamps,
    sizes: {
      [SizeMeasures.CHANGED_LINES]: changedLines,
      [SizeMeasures.ADDITIONS]: prInfo.additions,
      [SizeMeasures.DELETIONS]: prInfo.deletions,
    },
    changedPaths: files?.map((file) => file.path),
    previousPaths: files?.flatMap(listPreviousPath),
    reports,
  };
  if (prInfo.baseRef !== undefined) {
    facts.baseRef = prInfo.baseRef;
  }
  return facts;
}
