// The one secret the api opens: GitHub's URL fallback token, for the account
// that owns it. Nothing here takes a type, so no caller opens a provider's key
// or a tracker's token through it, and the opener refuses any other row.
import { ConnectionTypes } from "types/connections";
import type { Result } from "types/utils";
import type { CryptoError, KeyProvider } from "../../auth/crypto";
import type { ReviewerId } from "../../types";
import { CONNECTION_RECHECK_MIN_INTERVAL_MS } from "./consts";
import { openConnectionSecret } from "./seal";
import {
  FallbackTokenOpenings,
  FallbackTokenRefusals,
  type FallbackTokenDeps,
  type FallbackTokenOpening,
  type FallbackTokenRecheck,
  type FallbackTokenRecheckDeps,
  type FallbackTokenRefusal,
  type SealedConnection,
} from "./types";

/** Opens a `github` row's token; every other type's row is refused unopened. */
export async function openGitHubFallbackToken(
  provider: KeyProvider,
  sealed: SealedConnection,
): Promise<Result<string, FallbackTokenRefusal | CryptoError>> {
  if (sealed.type !== ConnectionTypes.GITHUB) {
    return {
      ok: false,
      error: { code: FallbackTokenRefusals.NOT_THE_FALLBACK_TOKEN },
    };
  }
  return openConnectionSecret(provider, sealed);
}

/**
 * The token, opened for this one use, when `reviewerId` owns it. The row is
 * read on every call and nothing is kept, so a replace or a remove acts on the
 * next request.
 */
export async function openFallbackTokenFor(
  deps: FallbackTokenDeps,
  reviewerId: ReviewerId,
): Promise<FallbackTokenOpening> {
  const row = await deps.store.findFallbackToken();
  if (row === undefined) {
    return { kind: FallbackTokenOpenings.NOT_SERVED };
  }
  if (row.ownerId === undefined) {
    return { kind: FallbackTokenOpenings.OWNER_PENDING };
  }
  if (row.ownerId !== reviewerId) {
    return { kind: FallbackTokenOpenings.NOT_SERVED };
  }

  const opened = await openGitHubFallbackToken(deps.keyProvider, row);
  if (!opened.ok) {
    return { kind: FallbackTokenOpenings.UNOPENABLE, keyRef: row.keyRef };
  }
  return { kind: FallbackTokenOpenings.OWNED, token: opened.value };
}

/**
 * Asks for the URL fallback token's check again from a request or a job,
 * without waiting on it: at most once per `CONNECTION_RECHECK_MIN_INTERVAL_MS`
 * in this process, so a polled route opens no transaction per request. The
 * store takes nothing too soon after the last check, nor while one waits.
 * Only the time of the last ask is kept, never anything of the token.
 */
export function createFallbackTokenRecheck(
  deps: FallbackTokenRecheckDeps,
): FallbackTokenRecheck {
  const now = deps.now ?? (() => new Date());
  let lastAskedMs: number | undefined;
  return () => {
    const asked = now();
    const sinceLastMs =
      lastAskedMs === undefined ? undefined : asked.getTime() - lastAskedMs;
    if (
      sinceLastMs !== undefined &&
      sinceLastMs < CONNECTION_RECHECK_MIN_INTERVAL_MS
    ) {
      return;
    }
    lastAskedMs = asked.getTime();
    deps.store
      .requestRecheck(ConnectionTypes.GITHUB, asked)
      .catch(deps.onFailure);
  };
}
