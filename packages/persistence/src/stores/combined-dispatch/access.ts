import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { AccessLevels } from "types/access-levels";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import type { Tx } from "../../db/handle";
import { apiToken } from "../../schema/api-token";
import { authSession } from "../../schema/auth-session";
import { connection } from "../../schema/connection";
import { isConnectionId } from "../../types";
import type { StoredCombinedRequest } from "../combined-request/types";

export async function hasActiveConnection(
  tx: Tx,
  id: string,
): Promise<boolean> {
  if (!isConnectionId(id)) {
    return false;
  }
  const [row] = await tx
    .select({ id: connection.id })
    .from(connection)
    .where(
      and(
        eq(connection.id, id),
        eq(connection.state, ConnectionStates.ACTIVE),
        eq(connection.type, ConnectionTypes.OPENAI),
      ),
    )
    .for("share");
  return Boolean(row);
}

export async function hasActiveCaller(
  tx: Tx,
  request: StoredCombinedRequest,
): Promise<boolean> {
  const { grantId, reviewerId } = request;
  const now = sql`clock_timestamp()`;
  const [session] = await tx
    .select({ id: authSession.grantId })
    .from(authSession)
    .where(
      and(
        eq(authSession.grantId, grantId),
        eq(authSession.reviewerId, reviewerId),
        gt(authSession.expiresAt, now),
      ),
    )
    .limit(1)
    .for("share");
  if (session) {
    return true;
  }
  const [token] = await tx
    .select({ id: apiToken.grantId })
    .from(apiToken)
    .where(
      and(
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
