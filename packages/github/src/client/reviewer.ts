import type { Octokit } from "octokit";
import { createUserOctokit, fetchUserInstallations } from "../auth/oauth";
import { fetchPersonByLogin } from "../operations/person";
import type { RepositoryRef } from "../operations/pull-request/types";
import { listInstallationRepositoriesForUser } from "../operations/repo";
import { buildAccountReader } from "./account-reader";
import { CREATE_OCTOKIT_OPTIONS } from "./consts";
import {
  createRepoReadRunner,
  selectOperatorFallback,
} from "./operator-fallback";
import { buildReviewerRepoClient } from "./reviewer-repo";
import {
  createTokenState,
  runOnReviewerToken,
  type TokenState,
} from "./reviewer-token";
import type {
  PatientCallRunner,
  RateLimitPatience,
  ReviewerBindingOptions,
  ReviewerCredential,
  ReviewerGitHub,
  ReviewerRepoClient,
  ReviewerRunners,
} from "./types";

function createTokenRunner(
  state: TokenState,
  buildClient: (token: string, patience?: RateLimitPatience) => Octokit,
): PatientCallRunner {
  return (call, _context, patience) =>
    runOnReviewerToken(state, (token) => call(buildClient(token, patience)));
}

/**
 * The reviewer's GitHub, for one request or job. Writes run on the reviewer's
 * token only; `operatorReads` adds the operator token as a second try for a
 * denied read within that one pull request's reach.
 */
export function bindReviewerGitHub(
  credential: ReviewerCredential,
  options: ReviewerBindingOptions,
): ReviewerGitHub {
  const createOctokit = options.octokitFactory ?? createUserOctokit;
  const { quickReads, maxRetryAfterSeconds } = options;
  const state = createTokenState(credential);
  const own = createTokenRunner(state, (token, patience) =>
    createOctokit(token, { quickReads, maxRetryAfterSeconds, ...patience }),
  );
  const create = createTokenRunner(state, (token) =>
    createOctokit(token, CREATE_OCTOKIT_OPTIONS),
  );

  function forRepo(repo: RepositoryRef): ReviewerRepoClient {
    const fallback = selectOperatorFallback(
      options.operatorReads,
      repo,
      options.log,
    );
    const runners: ReviewerRunners = {
      read: createRepoReadRunner(
        own,
        (token) => createOctokit(token, { maxRetryAfterSeconds }),
        fallback,
      ),
      own,
      create,
    };
    return buildReviewerRepoClient(repo, runners);
  }

  return {
    ...buildAccountReader(own),
    forRepo,
    listUserInstallations() {
      return own(
        (octokit) => fetchUserInstallations(octokit),
        "list user installations",
      );
    },
    listInstallationRepositories(installationId) {
      return own(
        (octokit) =>
          listInstallationRepositoriesForUser(octokit, installationId),
        "list installation repositories",
      );
    },
    fetchPersonByLogin(login) {
      return own(
        (octokit) => fetchPersonByLogin(octokit, login),
        "fetch person by login",
      );
    },
  };
}
