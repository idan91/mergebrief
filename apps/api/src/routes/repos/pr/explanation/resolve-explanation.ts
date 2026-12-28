import {
  ExplanationModes,
  isExplanationTurnedOff,
  readExplanationPolicy,
} from "brief-core/explanation-policy";
import { createArtifactStore } from "persistence";
import { AccessLevels, PrStates } from "types";
import {
  AccessFootings,
  type PullRequestAccess,
} from "../../../../access/types";
import { readMergedHead } from "./read-merged-head";
import type { BriefQuery } from "../reads/schemas";
import type { ExplanationContext, ExplanationReading } from "./types";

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
  const verifyMerge =
    policy &&
    access.row.state === PrStates.MERGED &&
    access.footing === AccessFootings.REVIEWER &&
    access.row.githubUnreachableAt === null &&
    access.row.baseSha === span.base;
  const revision = verifyMerge
    ? await readMergedHead(ctx, access, span)
    : { row: access.row, verified: true };
  const row = revision?.row;
  const current =
    row?.baseSha === span.base &&
    row.githubHeadSha === span.head &&
    row.githubUnreachableAt === null;
  const verifiedRevision = current && revision?.verified === true;
  const open = row?.state === PrStates.OPEN;
  const requestable = open || row?.state === PrStates.MERGED;
  const automatic =
    current && open && installed && policy?.mode === ExplanationModes.AUTOMATIC;
  const canRequest = Boolean(
    policy?.route &&
    ctx.explanation &&
    verifiedRevision &&
    requestable &&
    access.footing === AccessFootings.REVIEWER &&
    access.session.scope === AccessLevels.EXTERNAL_WRITE,
  );
  return {
    brief,
    policy,
    current,
    verifiedRevision,
    canRequest,
    automatic,
    offForInstance: isExplanationTurnedOff(settings),
    target: { pullRequestId, briefId: brief.id },
  };
}
