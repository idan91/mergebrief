import type { PrSpanResult } from "brief-core/pr-span";
import { MAX_BRIEFED_CHANGED_FILES } from "brief-core/types";
import {
  isNotAcceptable,
  type PullRequestFile,
  type PullRequestInfo,
} from "github";

import {
  acquireRepoConfig,
  buildRepoConfigOrigin,
  type AcquiredRepoConfig,
} from "../../repo-config";
import {
  RunDecisionKinds,
  type CoreMessageLog,
  type GeneratingRun,
  type PreClaimReads,
  type RunContext,
  type RunInputs,
} from "../types";
import { getPrLocator, requireRunSettings } from "../utils";
import { resolveEntryCommentAllowed } from "./entry-comment-gate";
import { throwOnGitHubFailure } from "./errors";
import { buildPrMetadata, recordResolvedStack } from "./pr-metadata";
import { createRevisionSpanReader } from "./revision-span";
import { throwOnClaimLost } from "./supersession-watch";
import { createTicketContextLoader } from "./ticket-context";

/**
 * Start the head polls and read what every artifact is built from. The
 * revision span is read here, before any model call, because the anchoring
 * plan needs it and a transient failure must retry before spend. The reads
 * start together and are unwrapped in a fixed order, so when several fail the
 * same one decides between a retry and a stop.
 */
export async function prepareRunInputs(
  context: RunContext,
  decision: GeneratingRun,
  reads: PreClaimReads,
): Promise<RunInputs> {
  const { deps, payload, source, prInfo, prRow, log } = context;
  context.watch.startPolling();
  const diffRead = readPullRequestDiff(context);
  const [pullRequestRead, spanRead, repoConfigRead] = await Promise.allSettled([
    readPullRequestAndRecordStack(context, reads.files, diffRead),
    readPreviousSpan(context, diffRead),
    readRunRepoConfig(context, decision, reads.repoConfig),
  ]);
  const { files, diff, meta } = unwrapRead(pullRequestRead);
  const prevSpanRead = unwrapRead(spanRead);
  const repoConfig = unwrapRead(repoConfigRead);
  await recordRunRepoConfig(context, decision, repoConfig);

  const locator = getPrLocator(prRow);
  const coreMessageLog: CoreMessageLog = (message) => log.info(message);
  const { linkFetch, trackerAccess, trackers } = requireRunSettings(
    context.run,
  );
  const loadContext = createTicketContextLoader(payload, {
    deps,
    source,
    prInfo,
    locator,
    meta,
    linkFetch,
    trackerAccess,
    trackers,
    repoConfig,
    coreMessageLog,
    log,
  });
  const entryCommentAllowed = await resolveEntryCommentAllowed(payload, {
    prInfo,
    repoConfig,
    entryCommentManager: context.entryCommentManager,
    log,
  });

  return {
    files,
    diff,
    locator,
    meta,
    prevSpanRead,
    repoConfig,
    loadContext,
    entryCommentAllowed,
    coreMessageLog,
  };
}

/**
 * The stack is recorded as soon as these reads answer, never after the span:
 * `recordStack` compares no read times, so a late write would put an old open
 * list over a newer stack.
 */
async function readPullRequestAndRecordStack(
  context: RunContext,
  checkedFiles: readonly PullRequestFile[] | undefined,
  pendingDiff: Promise<string>,
) {
  const { source, prInfo, prRow, repo, log } = context;
  const [filesRead, diffRead, openListRead] = await Promise.allSettled([
    readPullRequestFiles(context, checkedFiles),
    pendingDiff,
    source.listOpenPullRequests(),
  ]);
  const files = unwrapRead(filesRead);
  const diff = unwrapRead(diffRead);
  const openPullRequests = unwrapRead(openListRead);

  const meta = buildPrMetadata({ prInfo, files, prRow, openPullRequests, log });
  await recordResolvedStack({ repo, prRow, meta, log, now: new Date() });
  return { files, diff, meta };
}

async function readPullRequestFiles(
  context: RunContext,
  checkedFiles: readonly PullRequestFile[] | undefined,
): Promise<readonly PullRequestFile[]> {
  if (checkedFiles !== undefined) {
    return checkedFiles;
  }
  return throwOnGitHubFailure(await context.source.fetchPullRequestFiles());
}

/**
 * GitHub's PR diff refuses past its size limits with a 406; the compare diff
 * of the same base...head span has no file cap. MergeBrief stops at
 * MAX_BRIEFED_CHANGED_FILES and trusts the compare diff only when it holds
 * every file the PR changes.
 */
async function readPullRequestDiff(context: RunContext): Promise<string> {
  const { source, prInfo, payload } = context;
  const diff = await source.fetchDiff();
  const isPastPullRequestLimit = !diff.ok && isNotAcceptable(diff.error);
  const canReadCompareDiff =
    isPastPullRequestLimit && !isPastBriefedFileCap(prInfo);
  if (!canReadCompareDiff) {
    return throwOnGitHubFailure(diff);
  }

  const compare = await source.fetchCheckedCompareDiff(
    prInfo.baseSha,
    payload.headSha,
    prInfo.changedFiles,
  );
  return throwOnGitHubFailure(compare);
}

function isPastBriefedFileCap(prInfo: PullRequestInfo): boolean {
  return prInfo.changedFiles > MAX_BRIEFED_CHANGED_FILES;
}

/**
 * Past the file cap a refused diff ends the run, so the span, whole compare
 * diffs of its own, waits until the diff is served.
 */
async function readPreviousSpan(
  context: RunContext,
  pendingDiff: Promise<string>,
): Promise<PrSpanResult | undefined> {
  const { prevBrief, prInfo } = context;
  if (prevBrief === undefined) {
    return undefined;
  }
  if (isPastBriefedFileCap(prInfo)) {
    await pendingDiff;
  }
  const readSpan = createRevisionSpanReader(context);
  return readSpan(prevBrief);
}

/**
 * A fresh run reads the default-branch config, failing open with
 * fetch-failed outcomes. A draft run over a stored brief reads it for the
 * Entry gate only. The config a pre-claim gate already read is reused, never
 * fetched twice.
 */
async function readRunRepoConfig(
  context: RunContext,
  decision: GeneratingRun,
  gateRepoConfig: AcquiredRepoConfig | undefined,
): Promise<AcquiredRepoConfig | undefined> {
  const fresh = decision.kind === RunDecisionKinds.FRESH;
  if (!fresh && !context.prInfo.draft) {
    return undefined;
  }
  return gateRepoConfig ?? acquireRepoConfig(context.source, context.log);
}

/**
 * Recorded before generation so a failed or superseded run keeps the
 * outcomes. A run over a stored brief records nothing: that config never
 * shaped the brief.
 */
async function recordRunRepoConfig(
  context: RunContext,
  decision: GeneratingRun,
  repoConfig: AcquiredRepoConfig | undefined,
): Promise<void> {
  if (decision.kind !== RunDecisionKinds.FRESH || repoConfig === undefined) {
    return;
  }
  const recorded = await context.projection.recordRepoConfig(
    context.target,
    decision.runId,
    buildRepoConfigOrigin(repoConfig),
  );
  throwOnClaimLost(recorded);
}

function unwrapRead<Value>(read: PromiseSettledResult<Value>): Value {
  if (read.status === "rejected") {
    throw read.reason;
  }
  return read.value;
}
