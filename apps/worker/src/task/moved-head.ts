// A run that finds its pull request on another head queues that head before it
// stands down: a url-box PR may have no App installation to deliver a webhook,
// and an installation's own push webhook may have been lost.
import type { PullRequestInfo } from "github";
import {
  createIngestRoutines,
  type AppDatabase,
  type GrantRowId,
  type PullRequestLifecycle,
  type PullRequestRowId,
  type PullRequestUpsertInput,
  type QueueMovedHeadInput,
  type RepoId,
  type ScopeContext,
} from "persistence";
import { PrStates } from "types/pull-requests";
import type { PushPolicySource } from "../push-policy";
import type { Logger } from "logging";
import type { Mutable } from "types/utils";

// Matches the paste door's window: coalesces a push burst into one follow-up
// instead of chasing every intermediate head.
const FOLLOW_UP_DEBOUNCE_SECONDS = 10;

interface MovedHeadInput {
  readonly repoId: RepoId;
  readonly prNumber: number;
  /** The live read that observed the newer head. */
  readonly info: PullRequestInfo;
  readonly log: Logger;
}

export interface UrlBoxMovedHeadInput extends MovedHeadInput {
  readonly grantId: GrantRowId;
}

export interface InstallationMovedHeadInput extends MovedHeadInput {
  readonly pullRequestId: PullRequestRowId;
  /** The head the run was queued for. */
  readonly leftHeadSha: string;
  readonly pushPolicy: PushPolicySource;
}

/** The lifecycle the live read reports; the url-box world briefs terminal PRs. */
function buildLifecycle(info: PullRequestInfo): PullRequestLifecycle {
  if (info.merged) {
    return {
      state: PrStates.MERGED,
      closedAt: info.closedAt ?? new Date(),
    };
  }
  if (info.state === "closed") {
    return {
      state: PrStates.CLOSED,
      closedAt: info.closedAt ?? new Date(),
    };
  }
  return { state: PrStates.OPEN };
}

function buildPullRequestUpsert(input: MovedHeadInput): PullRequestUpsertInput {
  const { info } = input;
  const pullRequest: Mutable<PullRequestUpsertInput> = {
    repoId: input.repoId,
    prNumber: input.prNumber,
    repoSlug: info.repoFullName,
    title: info.title,
    baseSha: info.baseSha,
    draft: info.draft,
    liveRead: { readAt: new Date(), headSha: info.headSha },
    ...buildLifecycle(info),
  };
  if (info.authorLogin !== null) {
    pullRequest.authorLogin = info.authorLogin;
  }
  return pullRequest;
}

export async function queueUrlBoxMovedHead(
  handle: AppDatabase,
  ctx: ScopeContext,
  input: UrlBoxMovedHeadInput,
): Promise<void> {
  const { info } = input;
  const outcome = await createIngestRoutines(handle, ctx).triggerGeneration({
    pullRequest: buildPullRequestUpsert(input),
    headSha: info.headSha,
    debounceSeconds: FOLLOW_UP_DEBOUNCE_SECONDS,
    grantId: input.grantId,
  });
  const head = info.headSha.slice(0, 8);
  if (outcome.coveredBy !== undefined) {
    input.log.info(
      `generate: URL pull request head advanced to ${head}, brief stored`,
    );
    return;
  }
  input.log.info(`generate: URL pull request head advanced, queued ${head}`);
}

/**
 * Queues nothing when the push's webhook already did, when the PR is no longer
 * open, or when the account is off the list, where the webhook stands down too.
 */
export async function queueInstallationMovedHead(
  handle: AppDatabase,
  ctx: ScopeContext,
  input: InstallationMovedHeadInput,
): Promise<void> {
  const { info } = input;
  if (info.state !== "open") {
    return;
  }
  const policy = await input.pushPolicy.read(info.repoOwnerId);
  if (!policy.accountListed) {
    input.log.info("generate: head advanced, its account is not listed");
    return;
  }

  const move: Mutable<QueueMovedHeadInput> = {
    pullRequestId: input.pullRequestId,
    leftHeadSha: input.leftHeadSha,
    pullRequest: buildPullRequestUpsert(input),
    headSha: info.headSha,
  };
  if (info.draft && policy.draftDebounceSeconds !== undefined) {
    move.regenerationDebounceSeconds = policy.draftDebounceSeconds;
  }
  const { queued } = await createIngestRoutines(handle, ctx).queueMovedHead(
    move,
  );
  if (queued) {
    const head = info.headSha.slice(0, 8);
    input.log.info(`generate: no webhook named head ${head}, queued it here`);
  }
}
