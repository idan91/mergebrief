import {
  ExplanationModes,
  type ExplanationPolicy,
} from "brief-core/explanation-policy";
import { ExplanationModels } from "types/explanation";
import { Efforts, Providers } from "types/generator-config";
import { Concerns, Specificities, type IntentCheck } from "brief-core/types";
import { HEAD_1, makePullRequestInfo } from "../generate/helpers";

export const pull = {
  ...makePullRequestInfo(HEAD_1),
  title: "Rename the exported name",
  changedFiles: 2,
  additions: 2,
  deletions: 1,
};

/** Rows the model must not be sent. */
export const GENERATED_ROW = '{"tables":[]}';
export const GENERATED_FILE = "meta/snapshot.json";
export const chunks = [
  {
    file: "public-name.ts",
    concern: Concerns.IMPLEMENTATION,
    riskSurface: ["a-custom-attribute"],
    loc: { added: 1, deleted: 1 },
  },
  {
    file: GENERATED_FILE,
    concern: Concerns.GENERATED,
    riskSurface: [],
    loc: { added: 1, deleted: 0 },
  },
];

/** What the repository says about its own words before the pull request. */
export const GUIDE_TEXT = `# Words

**Export**: A name other code can import.
**Digest**: Never mentioned by the pull request.
`;

const model = {
  provider: Providers.OPENAI,
  model: ExplanationModels.ASTRA,
  effort: Efforts.MEDIUM,
} as const;
export const policy = {
  mode: ExplanationModes.ON_DEMAND,
  allRepositories: false,
  repositories: [String(pull.repoId)],
  route: model,
} satisfies ExplanationPolicy;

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
