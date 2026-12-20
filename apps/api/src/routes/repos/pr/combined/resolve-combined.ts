import {
  COMBINED_SETTING_KEY,
  readCombinedPolicy,
} from "brief-core/combined-policy";
import { createArtifactStore } from "persistence";
import { type PullRequestAccess } from "../../../../access/types";
import type { BriefQuery } from "../reads/schemas";
import type { CombinedContext, CombinedReading } from "./types";

export async function resolveCombined(
  ctx: CombinedContext,
  access: PullRequestAccess,
  span: BriefQuery,
): Promise<CombinedReading | undefined> {
  const { settings } = await ctx.settings.read();
  const raw = settings.get(COMBINED_SETTING_KEY);
  const policy = readCombinedPolicy(raw, String(access.repoId));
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
  return {
    brief,
    policy,
    current,
    canRequest: false,
    target: { pullRequestId, briefId: brief.id },
  };
}
