import { readCombinedPolicy } from "brief-core/combined-policy";
import { createArtifactStore } from "persistence";
import { AccessLevels, PrStates } from "types";
import {
  AccessFootings,
  type PullRequestAccess,
} from "../../../../access/types";
import type { BriefQuery } from "../reads/schemas";
import type { CombinedContext, CombinedReading } from "./types";

export async function resolveCombined(
  ctx: CombinedContext,
  access: PullRequestAccess,
  span: BriefQuery,
): Promise<CombinedReading | undefined> {
  const { settings } = await ctx.settings.read();
  const installed =
    access.installation.kind === "installation" &&
    access.installation.installationId === access.row.installationId;
  const policy = readCombinedPolicy(settings, {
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
  const canRequest = Boolean(
    policy?.route &&
    ctx.combined &&
    current &&
    access.row.state === PrStates.OPEN &&
    access.footing === AccessFootings.REVIEWER &&
    access.session.scope === AccessLevels.EXTERNAL_WRITE,
  );
  return {
    brief,
    policy,
    current,
    canRequest,
    target: { pullRequestId, briefId: brief.id },
  };
}
