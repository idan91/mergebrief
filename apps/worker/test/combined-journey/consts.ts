import { CombinedModes, type CombinedPolicy } from "brief-core/combined-policy";
import { CombinedModels } from "types/combined";
import { Efforts, Providers } from "types/generator-config";
import { HEAD_1, makePullRequestInfo } from "../generate/helpers";

export const pull = {
  ...makePullRequestInfo(HEAD_1),
  changedFiles: 1,
  additions: 1,
  deletions: 1,
};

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
