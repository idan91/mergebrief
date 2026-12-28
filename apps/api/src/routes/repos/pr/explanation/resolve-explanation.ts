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
  const current =
    access.row.baseSha === span.base &&
    access.row.githubHeadSha === span.head &&
    access.row.githubUnreachableAt === null;
  const open = access.row.state === PrStates.OPEN;
  const requestable = open || access.row.state === PrStates.MERGED;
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
