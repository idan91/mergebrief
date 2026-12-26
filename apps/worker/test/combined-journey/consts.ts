import type {
  CombinedPolicy,
  CombinedRequest,
} from "brief-core/combined-policy";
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
const limits = {
  inputTokens: 100_000,
  outputTokens: 10_000,
  totalTokens: 110_000,
  timeoutMs: 30_000,
};
const transport: CombinedRequest["transport"] = {
  ...model,
  limits,
  singleAttempt: true,
  inclusiveOutput: true,
  hardDeadline: true,
  subscription: false,
};
export const route = {
  transport,
  framingTokens: 10,
  enforcesInputLimit: true,
} as const;

const allowance = { runs: 10, tokens: 1_000_000, micros: 1_000_000 };
export const policy = {
  display: true,
  initial: true,
  updates: true,
  limits,
  route: model,
  answerTokens: 4_000,
  reasoningTokens: 4_000,
  tariff: { inputMicrosPerMillion: 30_000, outputMicrosPerMillion: 30_000 },
  allowUnpricedSubscription: false,
  daily: {
    instance: allowance,
    repository: allowance,
    caller: allowance,
    pullRequest: allowance,
    provider: allowance,
  },
  repositories: [{ repoId: String(pull.repoId) }],
} satisfies CombinedPolicy;
