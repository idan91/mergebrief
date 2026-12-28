import {
  ExplanationModes,
  isExplanationTurnedOff,
  readExplanationPolicy,
} from "brief-core/explanation-policy";
import { createArtifactStore, createLiveReadStore } from "persistence";
import { AccessLevels, PrStates } from "types";
import {
  AccessFootings,
  type PullRequestAccess,
} from "../../../../access/types";
import { shapeLiveReadFacts } from "../../../live-read";
import { parseOwnerAndName } from "../../utils";
import type { BriefQuery } from "../reads/schemas";
import type { ExplanationContext, ExplanationReading } from "./types";

// A merge webhook can leave a pre-merge head in place. Merged rows are never due for another read.
async function readMergedHead(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  span: BriefQuery,
) {
  const repo = parseOwnerAndName(access.repoFullName);
  if (!repo || access.footing !== AccessFootings.REVIEWER) {
    return undefined;
  }
  const reader = access.github.forRepo(repo);
  const readAt = new Date();
  const live = await reader.fetchPullRequest(access.prNumber);
  if (!live.ok) {
    return undefined;
  }
  const pr = live.value;
  const matches =
    pr.repoId === access.repoId &&
    pr.state === PrStates.CLOSED &&
    pr.merged &&
    pr.baseSha === span.base;
  if (!matches) {
    return undefined;
  }

  const store = createLiveReadStore(ctx.handle, access.rowScope);
  const facts = shapeLiveReadFacts(pr, readAt);
  const { id, rowVersion } = access.row;
  const stored = await store.record(id, facts, { rowVersion });
  return stored?.githubHeadSha === pr.headSha ? stored : undefined;
}

export async function resolveExplanation(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  span: BriefQuery,
): Promise<ExplanationReading | undefined> {
  const { settings } = await ctx.settings.read();
  const installed =
    access.installation.kind === "installation" &&
    access.installation.installationId === access.row.installationId;
  const policy = readExplanationPolicy(settings, {
    repoId: String(access.repoId),
    installed,
  });
  const pullRequestId = access.row.id;
  const { briefs } = createArtifactStore(ctx.handle, access.rowScope);
  const brief = await briefs.get(pullRequestId, span.base, span.head);
  if (!brief) {
    return undefined;
  }
  const { githubHeadSha, githubReadAt, closedAt } = access.row;
  const unverifiedHead =
    githubHeadSha === null ||
    githubReadAt === null ||
    closedAt === null ||
    githubReadAt <= closedAt;
  const verifyMerge =
    policy &&
    access.row.state === PrStates.MERGED &&
    unverifiedHead &&
    access.row.githubUnreachableAt === null &&
    access.row.baseSha === span.base;
  const row = verifyMerge
    ? await readMergedHead(ctx, access, span)
    : access.row;
  const current =
    row?.baseSha === span.base &&
    row.githubHeadSha === span.head &&
    row.githubUnreachableAt === null;
  const open = row?.state === PrStates.OPEN;
  const requestable = open || row?.state === PrStates.MERGED;
  const automatic =
    current && open && installed && policy?.mode === ExplanationModes.AUTOMATIC;
  const canRequest = Boolean(
    policy?.route &&
    ctx.explanation &&
    current &&
    requestable &&
    access.footing === AccessFootings.REVIEWER &&
    access.session.scope === AccessLevels.EXTERNAL_WRITE,
  );
  return {
    brief,
    policy,
    current,
    canRequest,
    automatic,
    offForInstance: isExplanationTurnedOff(settings),
    target: { pullRequestId, briefId: brief.id },
  };
}
