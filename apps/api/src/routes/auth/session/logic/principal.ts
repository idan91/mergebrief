import type { SessionWithGrant, TokenWithGrant } from "persistence";
import { AuthChannels, type ViewerPrincipal } from "../types";
import { AccessLevels } from "types/access-levels";

export function derivePrincipalFromSession(
  resolved: SessionWithGrant,
): ViewerPrincipal {
  return {
    ...resolved.session,
    ghTokenCiphertext: resolved.grant.ghTokenCiphertext,
    keyRef: resolved.grant.keyRef,
    // A cookie has no row to hold a limit and the person is at the keyboard:
    // the browser is unlimited by construction, not by a stored value.
    scope: AccessLevels.EXTERNAL_WRITE,
    channel: AuthChannels.COOKIE,
  };
}

/**
 * Sentinel expiry for a no-expiry token's synthesized principal. The gate's
 * expiry decision already happened inside `createTokenAuth.resolveByHash`;
 * nothing downstream reads `expiresAt`, this only satisfies the row shape.
 */
const NO_EXPIRY_SENTINEL = new Date(8_640_000_000_000_000);

export function derivePrincipalFromApiToken({
  token,
  grant,
}: TokenWithGrant): ViewerPrincipal {
  return {
    id: token.id,
    sessionTokenHash: token.tokenHash,
    reviewerId: token.userId,
    reviewerLogin: token.userLogin,
    grantId: grant.id,
    ghTokenCiphertext: grant.ghTokenCiphertext,
    keyRef: grant.keyRef,
    expiresAt: token.expiresAt ?? NO_EXPIRY_SENTINEL,
    createdAt: token.createdAt,
    scope: token.scope,
    channel: AuthChannels.BEARER,
  };
}
