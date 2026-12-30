import type { PullRequestFile } from "github";
import {
  resolveStoredTriggerConditions,
  type EffectiveTriggerConditions,
} from "generators/trigger-conditions";
import {
  createIngestRoutines,
  readConditionStamps,
  type ConditionStamps,
} from "persistence";
import type { Mutable } from "types/utils";
import {
  addPathsMatch,
  awaitsStatusCheck,
  buildConditionFacts,
  canLaterLabelHold,
  deriveOwedStamps,
  evaluateTriggerConditions,
  isVerdictOnPaths,
  readHeadReports,
  type ConditionFacts,
  type ConditionReads,
  type HeadReports,
} from "condition-check";
import type { AcquiredRepoConfig } from "../../../repo-config";
import {
  ConditionCheckKinds,
  type ConditionCheckOutcome,
  type RunContext,
} from "../../types";
import { throwOnGitHubFailure } from "../errors";
import { acquireGateRepoConfig, isGateable } from "../run-gates";
import { isBoundForLargePool } from "../pool-routing";
import { postHeldEntry } from "./held-entry";

const HELD: ConditionCheckOutcome = { kind: ConditionCheckKinds.HELD };
const WAITING: ConditionCheckOutcome = { kind: ConditionCheckKinds.WAITING };

function buildProceedOutcome(
  repoConfig: AcquiredRepoConfig | undefined,
  files?: readonly PullRequestFile[],
): ConditionCheckOutcome {
  return { kind: ConditionCheckKinds.PROCEED, repoConfig, files };
}

/**
 * A gateable run, unless a Generate click stamped its head or the PR
 * generates on every push, which skips the conditions for every head.
 */
function isCheckable(context: RunContext): boolean {
  const { projected, prRow } = context;
  const stamped =
    projected !== undefined && projected.generateRequestedAt !== null;
  const everyPush = prRow.generateEveryPushAt !== null;
  const checkable = isGateable(context) && !stamped && !everyPush;
  return checkable;
}

/** The switch went on after pickup read the row; the store refused the hold under its lock. */
async function isEveryPushTurnedOnSincePickup(
  context: RunContext,
): Promise<boolean> {
  const row = await context.repo.pullRequests.getById(context.prRow.id);
  return row !== undefined && row.generateEveryPushAt !== null;
}

/**
 * Only a `paths` condition that can decide the verdict reads the file list
 * this early, and not in a run about to move to the large pool: unread paths
 * read as met, so that run routes and the large pool's run reads the list
 * once and decides. A failure classifies as the run's own later read would: a
 * transient one retries before any hold, so no head is held on a list it
 * never saw.
 */
async function readCheckedFiles(
  context: RunContext,
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): Promise<readonly PullRequestFile[] | undefined> {
  const pathsDecide = isVerdictOnPaths(effective, facts);
  const filesWait = !pathsDecide || isBoundForLargePool(context);
  if (filesWait) {
    return undefined;
  }
  return throwOnGitHubFailure(await context.source.fetchPullRequestFiles());
}

function requireConditionReads(context: RunContext): ConditionReads {
  const reads = context.source.conditionReads;
  if (reads === undefined) {
    throw new Error("a checked run has no condition reads");
  }
  return reads;
}

/** A failure other than a refused report read classifies as the paths read does. */
async function readRunHeadReports(
  context: RunContext,
  effective: EffectiveTriggerConditions,
  stamps: ConditionStamps,
): Promise<HeadReports> {
  const { prInfo } = context;
  const reports = await readHeadReports(
    requireConditionReads(context),
    effective,
    {
      headSha: prInfo.headSha,
      baseRef: prInfo.baseRef,
      pendingReviewRequests: prInfo.pendingReviewRequests,
      stamps,
    },
  );
  return throwOnGitHubFailure(reports);
}

/** A store error's class: its name and SQLSTATE, never its message, which may carry a connection string. */
interface StoreErrorClass {
  readonly errorName: string;
  readonly errorCode?: string;
}

function readErrorCode(error: unknown): string | undefined {
  const coded = typeof error === "object" && error !== null && "code" in error;
  if (!coded) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

/** A driver error may arrive wrapped by the query builder, its code on the cause. */
function classifyStoreError(error: unknown): StoreErrorClass {
  if (!(error instanceof Error)) {
    return { errorName: "unknown" };
  }
  const classified: Mutable<StoreErrorClass> = { errorName: error.name };
  const code = readErrorCode(error) ?? readErrorCode(error.cause);
  if (code !== undefined) {
    classified.errorCode = code;
  }
  return classified;
}

/**
 * A stamp write runs before any claim, so it writes only what the row lacks
 * and never fails the run: the condition was seen met either way, and the
 * next run that sees it met writes it again.
 */
async function writeOwedStamps(
  context: RunContext,
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): Promise<void> {
  const owed = deriveOwedStamps(effective, facts);
  const { pullRequests } = context.repo;
  const pullRequestId = context.prRow.id;
  try {
    if (owed.reviewRequested) {
      await pullRequests.stampReviewRequestedMet(pullRequestId);
    }
    if (owed.pathsDigest !== undefined) {
      await pullRequests.stampPathsMet(pullRequestId, owed.pathsDigest);
    }
  } catch (error) {
    context.log.warn("generate: condition stamp write failed", {
      reviewRequested: owed.reviewRequested,
      paths: owed.pathsDigest !== undefined,
      ...classifyStoreError(error),
    });
  }
}

/**
 * The short window of a first brief can end before a bot labels the pull
 * request or a quick check passes. True when this run ends here and a queued
 * job judges the head again at the end of the usual window.
 */
async function waitForLaterVerdict(context: RunContext): Promise<boolean> {
  const { deps, payload, log } = context;
  const ingest = createIngestRoutines(deps.handle, payload.ctx);
  const { waits } = await ingest.waitForUsualWindow({
    pullRequestId: payload.pullRequestId,
    headSha: payload.headSha,
  });
  if (waits) {
    log.info("generate: waiting out the usual window, the verdict may change");
  }
  return waits;
}

/**
 * Whether the run may go on to its claim. The instance's and the default
 * branch's conditions merge per kind (`resolveStoredTriggerConditions`); a
 * repo settings read a retry may clear is retried in the run. An unmet
 * condition holds the row and ends the run: no claim, no attempt, no model. A
 * hold the store refuses (a Generate click, a live claim, a kept status) stands
 * the run down; the click's job runs the head, but a PR turned to every push
 * goes on to the claim. A held head gets the held Entry. A verdict a label or
 * a check may still change waits for the usual window first, at no cost.
 */
export async function applyConditionCheck(
  context: RunContext,
  gateRepoConfig: AcquiredRepoConfig | undefined,
): Promise<ConditionCheckOutcome> {
  if (!isCheckable(context)) {
    return buildProceedOutcome(gateRepoConfig);
  }

  const { deps, log, prInfo, projection, target } = context;
  const repoConfig = gateRepoConfig ?? (await acquireGateRepoConfig(context));
  const effective = resolveStoredTriggerConditions(
    await deps.triggerConditions?.read(),
    repoConfig.settings?.triggerConditions,
  );
  const stamps = readConditionStamps(context.prRow);
  const reports = await readRunHeadReports(context, effective, stamps);
  const unreadFacts = buildConditionFacts(prInfo, stamps, undefined, reports);
  const files = await readCheckedFiles(context, effective, unreadFacts);
  const readFacts = buildConditionFacts(prInfo, stamps, files, reports);
  const facts = addPathsMatch(effective, readFacts, log);
  const unmet = evaluateTriggerConditions(effective, facts);
  await writeOwedStamps(context, effective, facts);
  const isMet = unmet.length === 0;
  const verdictMayChange = isMet
    ? canLaterLabelHold(effective, facts)
    : awaitsStatusCheck(unmet);
  if (verdictMayChange && (await waitForLaterVerdict(context))) {
    return WAITING;
  }
  if (isMet) {
    return buildProceedOutcome(repoConfig, files);
  }

  const held = await projection.markHeld(target, unmet);
  if (!held.ok) {
    if (await isEveryPushTurnedOnSincePickup(context)) {
      return buildProceedOutcome(repoConfig, files);
    }
    log.info("generate: condition hold stood down", { code: held.error.code });
    return HELD;
  }
  log.info("generate: head held on trigger conditions", {
    evt: "generation.hold",
    kinds: unmet.map((item) => item.kind),
  });
  await postHeldEntry(context, repoConfig, unmet);
  return HELD;
}
