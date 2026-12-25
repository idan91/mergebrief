import { createUserOctokit } from "../auth/oauth";
import { buildAccountReader } from "./account-reader";
import { buildRepoReader } from "./repo-reader";
import type {
  CallRunner,
  GitHubReader,
  OperatorBindingOptions,
  OperatorToken,
} from "./types";
import { isUnauthorized } from "./utils";

export function isOperatorToken(value: string): value is OperatorToken {
  return value.length > 0;
}

/** The operator's token, read-only: nothing written on it reaches GitHub. */
export function bindOperatorGitHub(
  token: OperatorToken,
  options: OperatorBindingOptions = {},
): GitHubReader {
  const createOctokit = options.octokitFactory ?? createUserOctokit;
  const run: CallRunner = async (call) => {
    const octokit = createOctokit(token, {
      isPersonWaiting: options.isPersonWaiting === true,
    });
    const result = await call(octokit);
    if (isUnauthorized(result)) {
      options.onRefused?.();
    }
    return result;
  };

  return {
    ...buildAccountReader(run),
    forRepo(repo) {
      return buildRepoReader(repo, run);
    },
  };
}
