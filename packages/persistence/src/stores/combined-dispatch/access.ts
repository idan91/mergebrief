import { isSubscriptionProvider } from "brief-core/combined-policy";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { AccessLevels } from "types/access-levels";
import type { Provider } from "types/generator-config";
import { ConnectionStates } from "types/connections";
import { internal, type AppDatabase, type Tx } from "../../db/handle";
import { apiToken } from "../../schema/api-token";
import { githubGrant } from "../../schema/github-grant";
import { authSession } from "../../schema/auth-session";
import { connection } from "../../schema/connection";
import { AuditChannels, isConnectionId, isApiTokenRowId } from "../../types";
import type { StoredCombinedRequest } from "../combined-request/types";

export async function hasActiveConnection(
  tx: Tx,
  id: string | undefined,
  provider: Provider,
): Promise<boolean> {
  if (isSubscriptionProvider(provider)) {
    return id === undefined;
  }
  if (!id || !isConnectionId(id)) {
    return false;
  }
  const [row] = await tx
    .select({ id: connection.id })
    .from(connection)
    .where(
      and(
        eq(connection.id, id),
        eq(connection.state, ConnectionStates.ACTIVE),
        eq(connection.type, provider),
      ),
    )
    .for("share");
  return Boolean(row);
}

export async function hasActiveCaller(
  tx: Tx,
  request: StoredCombinedRequest,
): Promise<boolean> {
  const { grantId, reviewerId, credential } = request;
  const now = sql`clock_timestamp()`;
  if (credential.channel === AuditChannels.COOKIE) {
    const [session] = await tx
      .select({ id: authSession.grantId })
      .from(authSession)
      .where(
        and(
          eq(authSession.id, credential.id),
          eq(authSession.grantId, grantId),
          eq(authSession.reviewerId, reviewerId),
          gt(authSession.expiresAt, now),
        ),
      )
      .limit(1)
      .for("share");
    return Boolean(session);
  }
  if (!isApiTokenRowId(credential.id)) {
    return false;
  }
  const [token] = await tx
    .select({ id: apiToken.grantId })
    .from(apiToken)
    .where(
      and(
        eq(apiToken.id, credential.id),
        eq(apiToken.grantId, grantId),
        eq(apiToken.userId, reviewerId),
        eq(apiToken.scope, AccessLevels.EXTERNAL_WRITE),
        isNull(apiToken.revokedAt),
        or(isNull(apiToken.expiresAt), gt(apiToken.expiresAt, now)),
      ),
    )
    .limit(1)
    .for("share");
  return Boolean(token);
}

/** Expiry can pass while the eligible request waits for the cap lock. */
export async function stillAuthorized(
  tx: Tx,
  request: StoredCombinedRequest,
): Promise<boolean> {
  const [grant] = await tx
    .select({ id: githubGrant.id })
    .from(githubGrant)
    .where(
      and(
        eq(githubGrant.id, request.grantId),
        eq(githubGrant.userId, request.reviewerId),
        gt(githubGrant.refreshExpiresAt, sql`clock_timestamp()`),
      ),
    );
  return Boolean(grant) && hasActiveCaller(tx, request);
}

export async function canReadCombinedJob(
  handle: AppDatabase,
  request: StoredCombinedRequest,
): Promise<boolean> {
  return internal(handle).transaction((tx) => stillAuthorized(tx, request));
}
