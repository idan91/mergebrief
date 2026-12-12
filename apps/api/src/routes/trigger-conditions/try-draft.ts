// Try a pull request: an unsaved block judged on one open pull request's
// head, read live from GitHub on the installation's credential at each call,
// through the same check the worker runs on a push. It stores nothing, stamps
// nothing and holds nothing. Hono-free: a failure is a Result for the handler.
import {
  buildConditionFacts,
  evaluateTriggerConditions,
  judgeEachCondition,
  readHeadReports,
  type ConditionReads,
} from "condition-check";
import {
  TriggerConditionsTryOutcomes,
  type TriggerConditionsPullsView,
  type TriggerConditionsTryView,
} from "contract";
import {
  resolveEffectiveTriggerConditions,
  type TriggerConditionsBlock,
} from "generators/trigger-conditions";
import type { GitHubCallFailure, InstallationRepoClient } from "github";
import {
  readConditionStamps,
  type RepoId,
  type TryPullStore,
} from "persistence";
import type { Result } from "types/utils";
import type { InstallationBinder } from "../../access/types";
import { parseOwnerAndName } from "../repos/utils";

export const TryDraftFailureKinds = {
  /** No open installation row for the pull request, or GitHub names no repository for it. */
  PULL_NOT_FOUND: "pull-not-found",
  GITHUB_FAILED: "github-failed",
} as const;

export type TryDraftFailure =
  | { readonly kind: typeof TryDraftFailureKinds.PULL_NOT_FOUND }
  | {
      readonly kind: typeof TryDraftFailureKinds.GITHUB_FAILED;
      readonly error: GitHubCallFailure;
    };

export interface TryDraftDeps {
  readonly pulls: TryPullStore;
  readonly bindInstallationGitHub: InstallationBinder;
}

export interface TryDraftRequest {
  readonly repoId: RepoId;
  readonly prNumber: number;
  readonly draft: TriggerConditionsBlock;
}

const PULL_NOT_FOUND: TryDraftFailure = {
  kind: TryDraftFailureKinds.PULL_NOT_FOUND,
};

function failGitHub(error: GitHubCallFailure): {
  readonly ok: false;
  readonly error: TryDraftFailure;
} {
  return {
    ok: false,
    error: { kind: TryDraftFailureKinds.GITHUB_FAILED, error },
  };
}

function bindConditionReads(
  client: InstallationRepoClient,
  prNumber: number,
): ConditionReads {
  return {
    listCheckRuns: (ref) => client.listCheckRuns(ref),
    listCommitStatuses: (ref) => client.listCommitStatuses(ref),
    listSubmittedReviews: () => client.listSubmittedReviews(prNumber),
    listRequiredStatusChecks: (branch) =>
      client.listRequiredStatusChecks(branch),
  };
}

/** The open pull requests whose push most recently asked for a brief. */
export async function listTryPulls(
  pulls: TryPullStore,
  limit: number,
): Promise<TriggerConditionsPullsView> {
  const listed = await pulls.listRecentlyPushed(limit);
  return {
    pulls: listed.map((pull) => ({
      repoId: String(pull.repoId),
      prNumber: pull.prNumber,
      repoSlug: pull.repoSlug,
      title: pull.title,
      pushedAt: pull.pushedAt.toISOString(),
    })),
  };
}

/**
 * The draft alone, as the instance's block with no repository's merged over
 * it, judged condition by condition on the head GitHub reports now. A `paths`
 * condition cannot reach here: the instance's check refuses it.
 */
export async function tryDraft(
  deps: TryDraftDeps,
  request: TryDraftRequest,
): Promise<Result<TriggerConditionsTryView, TryDraftFailure>> {
  const target = await deps.pulls.find(request.repoId, request.prNumber);
  if (target === undefined) {
    return { ok: false, error: PULL_NOT_FOUND };
  }
  const github = deps.bindInstallationGitHub(target.installationId);
  const repository = await github.fetchRepositoryById(target.repoId);
  if (!repository.ok) {
    return failGitHub(repository.error);
  }
  const ownerAndName = parseOwnerAndName(repository.value.fullName);
  if (ownerAndName === undefined) {
    return { ok: false, error: PULL_NOT_FOUND };
  }
  const client = github.forRepo(ownerAndName);
  const pull = await client.fetchPullRequest(target.prNumber);
  if (!pull.ok) {
    return failGitHub(pull.error);
  }

  const prInfo = pull.value;
  const stamps = readConditionStamps(target);
  const effective = resolveEffectiveTriggerConditions(request.draft, undefined);
  const reports = await readHeadReports(
    bindConditionReads(client, target.prNumber),
    effective,
    {
      headSha: prInfo.headSha,
      baseRef: prInfo.baseRef,
      pendingReviewRequests: prInfo.pendingReviewRequests,
      stamps,
    },
  );
  if (!reports.ok) {
    return failGitHub(reports.error);
  }
  const facts = buildConditionFacts(prInfo, stamps, undefined, reports.value);
  const held = evaluateTriggerConditions(effective, facts).length > 0;
  return {
    ok: true,
    value: {
      headSha: prInfo.headSha,
      outcome: held
        ? TriggerConditionsTryOutcomes.HELD
        : TriggerConditionsTryOutcomes.MET,
      conditions: judgeEachCondition(effective, facts).map((verdict) => ({
        ...verdict,
        met: verdict.unmet.length === 0,
      })),
    },
  };
}
