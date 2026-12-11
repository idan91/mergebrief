// A verified callback becomes a session: exchange the code, resolve the
// reviewer, hand both tokens to a new grant row that seals them, and create
// the session that links it, ending the browser's older session of the same
// reviewer. No token or secret is ever logged.
import { randomBytes } from "node:crypto";
import {
  deleteUserToken,
  exchangeWebFlowCode,
  fetchAuthenticatedUser,
  OAuthErrorCodes,
  type GitHubOAuthApp,
} from "github";
import {
  createSessionAuth,
  type CryptoError,
  type OrphanedGrant,
  type ReviewerId,
} from "persistence";
import { SignInFailures, type SignInFailure } from "contract";
import type { Logger } from "logging";
import type { Result } from "types";
import { checkTokenAccess } from "../../../access/instance-access";
import { TokenAccessFailures } from "../../../access/types";
import { revokeOrphanedGrantsAtGitHub } from "../session/logic/revoke-at-github";
import type { AuthRouteDeps } from "../session/types";
import { sha256Hex } from "../session/utils";

const SESSION_TOKEN_BYTES = 32;

/** The callback's query once its state matched the cookie. */
export interface VerifiedCallback {
  readonly code: string;
  readonly state: string;
}

/** A stored session's cookie value and the grants its older session left with no referent. */
export interface CompletedSignIn {
  readonly sessionToken: string;
  readonly endedGrants: readonly OrphanedGrant[];
}

interface SignedInSession {
  readonly sessionToken: string;
  readonly reviewerId: ReviewerId;
  readonly reviewerLogin: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly refreshExpiresAt: Date;
  readonly olderSessionToken: string | undefined;
}

/** A token no grant will hold has no reason to stay live at GitHub. */
async function revokeUnusedToken(
  oauthApp: GitHubOAuthApp,
  accessToken: string,
  log: Logger,
): Promise<void> {
  const revoked = await deleteUserToken(oauthApp, { accessToken });
  if (!revoked.ok) {
    log.warn("sign-in refused: GitHub did not revoke the unused token", {
      code: revoked.error.code,
    });
  }
}

/**
 * The access rule on a token nothing holds yet. The lists come from the
 * database, so the read can throw; the fresh token is revoked before the
 * error travels on, because no session will ever own it.
 */
async function checkFreshTokenAccess(
  deps: AuthRouteDeps,
  oauthApp: GitHubOAuthApp,
  accessToken: string,
  reviewerId: ReviewerId,
  log: Logger,
): ReturnType<typeof checkTokenAccess> {
  try {
    return await checkTokenAccess(deps, accessToken, reviewerId);
  } catch (error) {
    await revokeUnusedToken(oauthApp, accessToken, log);
    throw error;
  }
}

/**
 * Answers the session token the cookie carries; `olderSessionToken` is the
 * cookie the browser already held. Revokes nothing at GitHub: the caller
 * answers first, then hands `endedGrants` to `revokeEndedGrants`.
 */
export async function completeSignIn(
  deps: AuthRouteDeps,
  oauthApp: GitHubOAuthApp,
  callback: VerifiedCallback,
  olderSessionToken: string | undefined,
  log: Logger,
): Promise<Result<CompletedSignIn, SignInFailure>> {
  const tokens = await exchangeWebFlowCode(oauthApp, callback);
  if (!tokens.ok) {
    if (tokens.error.code === OAuthErrorCodes.CLIENT_MISCONFIGURED) {
      log.error("sign-in refused: GitHub refused the App's OAuth credentials", {
        kind: tokens.error.oauthError,
      });
    } else {
      log.debug("sign-in refused: GitHub rejected the code");
    }
    return { ok: false, error: SignInFailures.SIGN_IN_FAILED };
  }

  const user = await fetchAuthenticatedUser(tokens.value.accessToken);
  if (!user.ok) {
    log.warn("sign-in failed: GitHub did not answer the user read");
    return { ok: false, error: SignInFailures.GITHUB_UNAVAILABLE };
  }

  const { accessToken } = tokens.value;
  const { reviewerId } = user.value;
  const allowed = await checkFreshTokenAccess(
    deps,
    oauthApp,
    accessToken,
    reviewerId,
    log,
  );
  if (!allowed.ok) {
    await revokeUnusedToken(oauthApp, accessToken, log);
    if (allowed.error === TokenAccessFailures.UNAVAILABLE) {
      return {
        ok: false,
        error: SignInFailures.GITHUB_UNAVAILABLE,
      };
    }
    log.info("sign-in refused: the account is not allowed on this instance", {
      reviewerId: String(reviewerId),
    });
    return {
      ok: false,
      error: SignInFailures.NOT_ALLOWED,
    };
  }

  const sessionToken = randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
  const stored = await storeSession(deps, {
    sessionToken,
    reviewerId: user.value.reviewerId,
    reviewerLogin: user.value.reviewerLogin,
    accessToken: tokens.value.accessToken,
    refreshToken: tokens.value.refreshToken,
    refreshExpiresAt: tokens.value.refreshTokenExpiresAt,
    olderSessionToken,
  });
  if (!stored.ok) {
    log.error("sign-in failed: the GitHub tokens could not be sealed");
    return { ok: false, error: SignInFailures.SIGN_IN_FAILED };
  }

  return { ok: true, value: { sessionToken, endedGrants: stored.value } };
}

/**
 * Revokes at GitHub the grants the browser's older session left, without the
 * callback waiting on it: the old cookie is already dead, so every request
 * the browser sends before the new cookie lands answers 401 `signed-out`.
 */
export function revokeEndedGrants(
  deps: AuthRouteDeps,
  endedGrants: readonly OrphanedGrant[],
  log: Logger,
): void {
  revokeOrphanedGrantsAtGitHub(deps, endedGrants, log).catch(
    (error: unknown) => {
      log.error("sign-in: revoking the older session's grant failed", {
        err: error,
      });
    },
  );
}

/**
 * The credential pair lands sealed on a fresh grant row and the session links
 * it, in one transaction that also ends the older session; a key the provider
 * cannot resolve changes nothing. Session lifetime is the refresh token's;
 * access-token freshness is lazy refresh on a 401. Answers the grants the
 * older session left with no referent.
 */
async function storeSession(
  deps: AuthRouteDeps,
  signedIn: SignedInSession,
): Promise<Result<readonly OrphanedGrant[], CryptoError>> {
  const { olderSessionToken } = signedIn;
  const created = await createSessionAuth(deps.handle).createSessionWithGrant({
    sessionTokenHash: sha256Hex(signedIn.sessionToken),
    endsSessionTokenHash:
      olderSessionToken === undefined
        ? undefined
        : sha256Hex(olderSessionToken),
    reviewerLogin: signedIn.reviewerLogin,
    grant: {
      userId: signedIn.reviewerId,
      accessToken: signedIn.accessToken,
      refreshToken: signedIn.refreshToken,
      keyProvider: deps.auth.keyProvider,
      keyRef: deps.auth.sessionKeyRef,
      refreshExpiresAt: signedIn.refreshExpiresAt,
    },
  });
  if (!created.ok) {
    return created;
  }
  return { ok: true, value: created.value.endedGrants };
}
