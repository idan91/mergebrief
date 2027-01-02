import { buildAccountReader, buildReviewerAccount } from "./account-reader";
import { buildInstallationRepoClient } from "./installation-repo";
import { buildRepoReader } from "./repo-reader";
import { buildReviewerRepoClient } from "./reviewer-repo";
import type { AppInstallationAccount } from "../operations/app-installations";
import { InstallationPresences } from "../operations/installation/types";
import {
  createExchange,
  createFixedRunner,
  createInstallationRunner,
  createReportingRunner,
  createReviewerRunners,
} from "./runners";
import { CredentialKinds, type FakeGitHub } from "./types";
import { answerNotFound, answerOk } from "./utils";
import { createFakeWorld, type FakeWorld } from "./world";

function listInstalledAccounts(world: FakeWorld): AppInstallationAccount[] {
  const accounts: AppInstallationAccount[] = [];
  for (const installation of world.listInstallations()) {
    if (installation.accountId !== undefined) {
      accounts.push({
        id: installation.accountId,
        login: installation.accountLogin,
      });
    }
  }
  return accounts;
}

/**
 * An empty in-memory GitHub: a test arranges what exists, binds the
 * credentials the code under test would, and asserts on `calls`.
 */
export function makeFakeGitHub(reviewerId?: bigint): FakeGitHub {
  const world = createFakeWorld();
  const exchange = createExchange();
  const { send } = exchange;

  return {
    ...world,
    failOn(operation, failure, credential) {
      exchange.failOn(operation, failure, credential);
    },
    rejectToken(token) {
      exchange.rejectToken(token);
    },
    calls: exchange.calls,
    listCalls(operation) {
      return exchange.calls.filter((call) => call.operation === operation);
    },
    readComments(repo) {
      return new Map(world.findRepo(repo)?.comments);
    },
    readReviews(ref) {
      return world.findPullRequest(ref)?.reviews ?? [];
    },
    bindReviewerGitHub(credential, options) {
      const runners = createReviewerRunners(send, credential, options);
      return {
        ...buildAccountReader(world, runners.own),
        ...buildReviewerAccount(world, runners.own),
        forRepo(repo) {
          const read = runners.forRepo(repo);
          return buildReviewerRepoClient(world, repo, {
            reviewerId,
            read,
            own: runners.own,
          });
        },
      };
    },
    bindInstallationGitHub(installationId) {
      const run = createInstallationRunner(send, installationId, (id) =>
        world.isInstallationRemoved(id),
      );
      return {
        ...buildAccountReader(world, run),
        forRepo(repo) {
          return buildInstallationRepoClient(world, repo, run);
        },
        listInstallationRepoIds() {
          return run({
            operation: "listInstallationRepoIds",
            input: { installationId },
            answer: () =>
              answerOk(world.findInstallationRepoIds(installationId)),
          });
        },
      };
    },
    async readInstallationPresence(installationId) {
      return send(
        { kind: CredentialKinds.APP },
        {
          operation: "readInstallationPresence",
          input: { installationId },
          onNotFound: () => InstallationPresences.GONE,
          answer: () => {
            if (world.isInstallationRemoved(installationId)) {
              return answerNotFound("read installation presence");
            }
            return answerOk(InstallationPresences.PRESENT);
          },
        },
      );
    },
    async listAppInstallationAccounts() {
      return send(
        { kind: CredentialKinds.APP },
        {
          operation: "listAppInstallationAccounts",
          input: undefined,
          answer: () => answerOk(listInstalledAccounts(world)),
        },
      );
    },
    bindOperatorGitHub(token, options = {}) {
      const run = createReportingRunner(
        createFixedRunner(send, { kind: CredentialKinds.OPERATOR, token }),
        options.onRefused,
      );
      return {
        ...buildAccountReader(world, run),
        forRepo(repo) {
          return buildRepoReader(world, repo, run);
        },
      };
    },
  };
}
