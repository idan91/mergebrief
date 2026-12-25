import {
  isOperatorToken,
  OperatorTokenReads,
  type bindOperatorGitHub,
  type GitHubReader,
  type OperatorToken,
  type OperatorTokenRead,
  type OperatorTokenSource,
} from "github";
import type { Logger } from "logging";
import {
  createTenantRepository,
  FallbackTokenOpenings,
  openFallbackTokenFor,
  type FallbackTokenDeps,
  type ConnectionRecheck,
  type ReviewerId,
} from "persistence";
import { ConnectionTypes } from "types/connections";
import type { AuthRouteDeps } from "../routes/auth/session/types";
import { isGitHubDenial } from "../shared-errors/failures";
import { REQUEST_MAX_RETRY_AFTER_SECONDS } from "./consts";
import {
  AccessFootings,
  type CachedOperatorRepoAccess,
  type OperatorRungRequest,
} from "./types";

export interface FallbackTokenKeyDeps extends FallbackTokenDeps {
  readonly log: Logger;
}

export interface OperatorTokenSourceDeps extends FallbackTokenKeyDeps {
  /** Asks the worker to check a Connection again (`createConnectionRecheck`); only the `github` one here. */
  readonly requestCheck: ConnectionRecheck;
}

/** What binding the operator's reader needs: the token's source and the binder. */
export interface OperatorReaderDeps {
  readonly operatorToken?: OperatorTokenSource | undefined;
  readonly auth: { readonly bindOperatorGitHub: typeof bindOperatorGitHub };
}

/**
 * The URL fallback token as the api reads it: its Connection, read and
 * opened on each call for the account that owns it, and kept nowhere. The
 * one secret the api opens, through the one opener persistence lets it call.
 * A token no check has read the owner of, or one GitHub refused, asks for
 * its check again.
 */
export function createOperatorTokenSource(
  deps: OperatorTokenSourceDeps,
): OperatorTokenSource {
  return {
    async openFor(reviewerId): Promise<OperatorTokenRead> {
      const opening = await openFallbackTokenFor(deps, reviewerId);
      if (opening.kind === FallbackTokenOpenings.OWNER_PENDING) {
        deps.requestCheck(ConnectionTypes.GITHUB);
        return { kind: OperatorTokenReads.OWNER_PENDING };
      }
      if (opening.kind === FallbackTokenOpenings.UNOPENABLE) {
        deps.log.warn(
          "the URL fallback token does not open under the settings key, so it serves nobody: set the key it was sealed under in the api's environment",
          { connectionType: ConnectionTypes.GITHUB, keyRef: opening.keyRef },
        );
        return { kind: OperatorTokenReads.NOT_SERVED };
      }
      if (
        opening.kind === FallbackTokenOpenings.NOT_SERVED ||
        !isOperatorToken(opening.token)
      ) {
        return { kind: OperatorTokenReads.NOT_SERVED };
      }
      return { kind: OperatorTokenReads.OWNED, token: opening.token };
    },
    reportRefused() {
      deps.requestCheck(ConnectionTypes.GITHUB);
    },
  };
}

/**
 * At boot: names, once, a settings key the URL fallback token in use cannot
 * open under. The api still serves, and the token serves nobody until the
 * key is set.
 */
export async function checkFallbackTokenKey(
  deps: FallbackTokenKeyDeps,
): Promise<void> {
  const row = await deps.store.findFallbackToken();
  if (row === undefined) {
    return;
  }
  const key = await deps.keyProvider.resolveKey(row.keyRef);
  if (!key.ok) {
    deps.log.error(
      `api composition: ${row.keyRef} is not set in the api's environment, so the URL fallback token does not open and serves nobody; set it as the worker has it`,
      { connectionType: row.type, connectionId: row.id },
    );
  }
}

/**
 * The operator PAT, only for the reviewer who owns it. Every door the token
 * has reads it here, so anyone else sees an instance with no operator PAT at
 * all, as does everyone while no check has found its owner.
 */
export async function resolveOperatorTokenFor(
  deps: Pick<AuthRouteDeps, "operatorToken">,
  reviewerId: ReviewerId,
): Promise<OperatorToken | undefined> {
  const read = await deps.operatorToken?.openFor(reviewerId);
  return read?.kind === OperatorTokenReads.OWNED ? read.token : undefined;
}

/** GitHub refused the token on a live call: the worker is asked to check it again. */
export function reportOperatorTokenRefused(
  deps: Pick<AuthRouteDeps, "operatorToken">,
): void {
  deps.operatorToken?.reportRefused();
}

/**
 * The operator's read-only GitHub for the token's owner, for a caller that
 * chooses itself what the operator may answer; `undefined` as for no PAT.
 */
export async function bindOperatorReader(
  deps: OperatorReaderDeps,
  reviewerId: ReviewerId,
): Promise<GitHubReader | undefined> {
  const token = await resolveOperatorTokenFor(deps, reviewerId);
  if (token === undefined) {
    return undefined;
  }
  return deps.auth.bindOperatorGitHub(token, {
    maxRetryAfterSeconds: REQUEST_MAX_RETRY_AFTER_SECONDS,
    onRefused: () => {
      reportOperatorTokenRefused(deps);
    },
  });
}

/**
 * The gate's second rung. Answers ONLY when every condition holds: the
 * denial is a 404/403 (not upstream trouble), an operator PAT is configured,
 * the reader owns it, the request names a PR, that PR exists
 * in the reader's OWN url-box world, and the PAT can read the repo.
 * Otherwise `undefined` and the caller collapses to the uniform 404.
 */
export async function resolveOperatorRepoAccess(
  deps: AuthRouteDeps,
  reviewerId: ReviewerId,
  denied: OperatorRungRequest,
): Promise<CachedOperatorRepoAccess | undefined> {
  if (!isGitHubDenial(denied.error) || !denied.requestedPr.ok) {
    return undefined;
  }
  const { repoId } = denied;
  const prNumber = denied.requestedPr.value;
  const owned = await createTenantRepository(deps.handle, {
    ownerUserId: reviewerId,
  }).pullRequests.getByNumber(repoId, prNumber);
  if (owned === undefined) {
    return undefined;
  }
  const operator = await bindOperatorReader(deps, reviewerId);
  if (operator === undefined) {
    return undefined;
  }
  const repo = await operator.fetchRepositoryById(repoId);
  if (!repo.ok) {
    return undefined;
  }
  return {
    footing: AccessFootings.OPERATOR,
    repoId,
    repoFullName: repo.value.fullName,
    prNumber,
    viewerCanPush: false,
    installation: { kind: "owner" },
  };
}
