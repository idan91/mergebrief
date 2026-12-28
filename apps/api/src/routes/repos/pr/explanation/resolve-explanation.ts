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
import type {
  ExplanationBrief,
  ExplanationContext,
  ExplanationReading,
  MergedExplanationRevision,
} from "./types";

export async function resolveExplanationBrief(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  span: BriefQuery,
): Promise<ExplanationBrief | undefined> {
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
  return {
    brief,
    policy,
    installed,
    offForInstance: isExplanationTurnedOff(settings),
    target: { pullRequestId, briefId: brief.id },
  };
}

export async function resolveExplanation(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  span: BriefQuery,
): Promise<ExplanationReading | undefined> {
  const resolved = await resolveExplanationBrief(ctx, access, span);
  if (!resolved) {
    return undefined;
  }
  const { installed, policy } = resolved;
  const verifyMerge =
    policy &&
    access.row.state !== PrStates.OPEN &&
    access.footing === AccessFootings.REVIEWER &&
    access.row.githubUnreachableAt === null &&
    access.row.baseSha === span.base;
  const revision: MergedExplanationRevision | undefined = verifyMerge
    ? await readMergedHead(ctx, access, span)
    : { row: access.row };
  const row = revision?.row;
  const current =
    row?.baseSha === span.base &&
    row.githubHeadSha === span.head &&
    row.githubUnreachableAt === null;
  const verificationFailure = revision?.unavailable;
  const open = row?.state === PrStates.OPEN;
  const requestable = open || row?.state === PrStates.MERGED;
  const automatic =
    current && open && installed && policy?.mode === ExplanationModes.AUTOMATIC;
  const canRequest = Boolean(
    policy?.route &&
    ctx.explanation &&
    current &&
    !verificationFailure &&
    requestable &&
    access.footing === AccessFootings.REVIEWER &&
    access.session.scope === AccessLevels.EXTERNAL_WRITE,
  );
  return {
    ...resolved,
    row: row ?? access.row,
    current,
    verificationFailure,
    canRequest,
    automatic,
  };
}
