import {
  COMBINED_SETTING_KEY,
  readCombinedPolicy,
} from "brief-core/combined-policy";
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
  const raw = settings.get(COMBINED_SETTING_KEY);
  const installed =
    access.installation.kind === "installation" &&
    access.installation.installationId === access.row.installationId;
  const policy = readCombinedPolicy(
    raw,
    String(access.repoId),
    settings,
    installed,
  );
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
  const eligible = policy?.display && (policy.initial || policy.updates);
  const canRequest = Boolean(
    eligible &&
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
