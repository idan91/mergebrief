import { CombinedModes, type CombinedPolicy } from "brief-core/combined-policy";
import { CombinedModels } from "types/combined";
import { Efforts, Providers } from "types/generator-config";
import { Specificities, type IntentCheck } from "brief-core/types";
import { HEAD_1, makePullRequestInfo } from "../generate/helpers";

export const pull = {
  ...makePullRequestInfo(HEAD_1),
  changedFiles: 1,
  additions: 1,
  deletions: 1,
};

/** What the repository says about its own words before the pull request. */
export const GUIDE_TEXT = `# Words

**Export**: A name other code can import.
**Digest**: Never mentioned by the pull request.
`;

const model = {
  provider: Providers.OPENAI,
  model: CombinedModels.ASTRA,
  effort: Efforts.MEDIUM,
} as const;
export const policy = {
  mode: CombinedModes.ON_DEMAND,
  allRepositories: false,
  repositories: [String(pull.repoId)],
  route: model,
} satisfies CombinedPolicy;

export const intentCheck: IntentCheck = {
  ticketUrls: [],
  ticketTitles: [],
  specificity: Specificities.PRECISE,
  scopeNote: "",
  accomplished: [
    {
      intent: "Export the new name.",
      quote: "export it as after",
      sourceUrl: "",
      groupIds: ["g1"],
      acknowledged: false,
    },
  ],
  statedButMissing: [],
  doneButUnstated: [],
  deviations: [],
  maskedFixes: [],
};

/** Stored in one order and read in the other, which is the one the page shows. */
export const changeGroups = [
  { id: "g1", title: "Update the callers", summary: "Callers use after." },
  { id: "g2", title: "Rename the export", summary: "before is now after." },
];
export const readingOrder = [
  { groupId: "g2", why: "The name the callers need." },
  { groupId: "g1", why: "Uses the new name." },
];
