// The URL fallback token as a url-box job reads it: its Connection, read and
// opened per job for the account that owns it, and kept nowhere. A token no
// check has read the owner of, or one GitHub refused, asks for its check again.
import {
  isOperatorToken,
  OperatorTokenReads,
  type OperatorTokenRead,
  type OperatorTokenSource,
} from "github";
import type { Logger } from "logging";
import {
  FallbackTokenOpenings,
  openFallbackTokenFor,
  type FallbackTokenDeps,
  type FallbackTokenRecheck,
} from "persistence";
import { ConnectionTypes } from "types/connections";

export interface FallbackTokenSourceDeps extends FallbackTokenDeps {
  readonly log: Pick<Logger, "warn">;
  /** Asks for the token's check again (`createFallbackTokenRecheck`). */
  readonly requestCheck: FallbackTokenRecheck;
}

/** A token that does not open serves nobody, and is named by its key ref. */
export function createFallbackTokenSource(
  deps: FallbackTokenSourceDeps,
): OperatorTokenSource {
  return {
    async openFor(reviewerId): Promise<OperatorTokenRead> {
      const opening = await openFallbackTokenFor(deps, reviewerId);
      if (opening.kind === FallbackTokenOpenings.OWNER_PENDING) {
        deps.requestCheck();
        return { kind: OperatorTokenReads.OWNER_PENDING };
      }
      if (opening.kind === FallbackTokenOpenings.UNOPENABLE) {
        deps.log.warn(
          "the URL fallback token does not open under the settings key, so it serves nobody",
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
      deps.requestCheck();
    },
  };
}
