import { Concerns, Roles, type Brief } from "brief-core/types";
import { ChangeGroupCategories } from "types/reviews";
import { repoConfigContextFixture } from "../../src/features/brief/test-utils/fixtures";
import {
  MEDIA_CONCERNS,
  MEDIA_DESCRIPTION,
  MEDIA_PR_NUMBER,
  MEDIA_SUMMARY,
} from "../fixtures/inbox";

export const SEED_ORIGIN = {
  provider: "stub",
  model: "stub",
  effort: "low",
} as const;

export const MEDIA_REPO_CONFIG = {
  ...repoConfigContextFixture,
  collisions: [],
};
export const MEDIA_ATTRIBUTES =
  MEDIA_REPO_CONFIG.policy?.firedCustomAttributes.map(
    (attribute) => attribute.name,
  ) ?? [];

const SEED_GROUP_ID = "g1";
const SEED_FILE = "README.md";

export interface SeedBriefInput {
  readonly repoSlug: string;
  readonly prNumber: number;
  readonly title: string;
  readonly baseSha: string;
  readonly headSha: string;
  readonly headIndex: number;
  readonly commitCount: number;
}

/** One group holding one chunk, with a tall Overview on the media fixture. */
export function buildSeedBrief(input: SeedBriefInput): Brief {
  const withMedia = input.prNumber === MEDIA_PR_NUMBER;
  const concernView = withMedia
    ? MEDIA_CONCERNS
    : [{ concern: Concerns.DOC, added: 1, deleted: 0 }];
  return {
    pr: {
      repo: input.repoSlug,
      number: input.prNumber,
      title: input.title,
      url: `https://github.com/${input.repoSlug}/pull/${String(input.prNumber)}`,
      sha: input.headSha,
      description: withMedia ? MEDIA_DESCRIPTION : "",
    },
    index: input.headIndex,
    commitRange: {
      base: input.baseSha,
      head: input.headSha,
      commitCount: input.commitCount,
    },
    generation: { ...SEED_ORIGIN },
    // This seed has two fewer fold headers than the full PR fixture.
    summary: withMedia
      ? `${MEDIA_SUMMARY}\n\n${input.title}\n\n## Changelog\n- ${input.title}`
      : input.title,
    changeGroups: [
      {
        id: SEED_GROUP_ID,
        title: input.title,
        summary: input.title,
        dominantCategory: ChangeGroupCategories.BUGFIX,
        secondaryCategories: [],
        uncertain: false,
        uncertainBetween: [],
      },
    ],
    chunks: [
      {
        id: "c1",
        changeGroupId: SEED_GROUP_ID,
        file: SEED_FILE,
        concern: Concerns.DOC,
        role: Roles.SUPPORTING,
        loc: { added: 1, deleted: 0 },
        addedRanges: [{ start: 1, end: 1 }],
        removedRanges: [],
        riskSurface: withMedia ? MEDIA_ATTRIBUTES : [],
      },
    ],
    concernView,
  };
}
