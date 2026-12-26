import {
  COMBINED_SETTING_KEYS,
  CombinedModes,
  isSubscriptionProvider,
  readCombinedPolicy,
  type EffectiveCombinedPolicy,
} from "brief-core/combined-policy";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { AccessLevels } from "types/access-levels";
import type { Provider } from "types/generator-config";
import { ConnectionStates } from "types/connections";
import { internal, type AppDatabase, type Tx } from "../../db/handle";
import { apiToken } from "../../schema/api-token";
import { githubGrant } from "../../schema/github-grant";
import { authSession } from "../../schema/auth-session";
import { connection } from "../../schema/connection";
import { instanceRevision } from "../../schema/instance-revision";
import { instanceSetting } from "../../schema/instance-setting";
import {
  AuditChannels,
  CombinedOrigins,
  isApiTokenRowId,
  isConnectionId,
} from "../../types";
import {
  CombinedCompletionReasons,
  type CombinedCompletionReason,
} from "../combined-completion/types";
import type { StoredCombinedRequest } from "../combined-request/types";
import { createInstanceSettingsStore } from "../instance-settings";
import { resolveScope } from "../scope";

type PolicyRequest = Pick<
  StoredCombinedRequest,
  "caller" | "ctx" | "inputs" | "repoId"
>;

/**
 * The policy the request was prepared under, held to the transaction's end.
 * It is an automatic request's only authority, so any other mode refuses one.
 */
export async function lockPolicy(
  tx: Tx,
  request: PolicyRequest,
): Promise<EffectiveCombinedPolicy | undefined> {
  const [revision] = await tx.select().from(instanceRevision).for("share");
  if (revision?.revision.toString() !== request.inputs.settingsRevision) {
    return undefined;
  }
  const rows = await tx
    .select({ key: instanceSetting.key, value: instanceSetting.value })
    .from(instanceSetting)
    .where(inArray(instanceSetting.key, COMBINED_SETTING_KEYS))
    .for("share");
  const settings = new Map<string, unknown>();
  for (const row of rows) {
    if (row.value !== null) {
      settings.set(row.key, JSON.parse(row.value));
    }
  }
  const policy = readCombinedPolicy(settings, {
    repoId: String(request.repoId),
    installed: isInstalled(request),
  });
  const automatic = request.caller.origin === CombinedOrigins.AUTOMATIC;
  if (automatic && policy?.mode !== CombinedModes.AUTOMATIC) {
    return undefined;
  }
  return policy;
}

/** Why a settings save refuses a request prepared before it, for the caller to be told. */
export async function readSettingsRefusal(
  handle: AppDatabase,
  request: PolicyRequest,
): Promise<CombinedCompletionReason | undefined> {
  const store = createInstanceSettingsStore(handle);
  const { settings, revision } = await store.read();
  if (String(revision) === request.inputs.settingsRevision) {
    return undefined;
  }
  const policy = readCombinedPolicy(settings, {
    repoId: String(request.repoId),
    installed: isInstalled(request),
  });
  return policy
    ? CombinedCompletionReasons.SETTINGS_CHANGED
    : CombinedCompletionReasons.DISABLED;
}

function isInstalled({ ctx }: Pick<StoredCombinedRequest, "ctx">) {
  return resolveScope(ctx).installationId !== null;
}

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

/** An automatic request has no session to lose. `lockPolicy` is its check before a send. */
export async function hasActiveCaller(
  tx: Tx,
  request: StoredCombinedRequest,
): Promise<boolean> {
  const { caller } = request;
  if (caller.origin === CombinedOrigins.AUTOMATIC) {
    return isInstalled(request);
  }
  const { grantId, reviewerId, credential } = caller;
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
  const { caller } = request;
  if (caller.origin === CombinedOrigins.AUTOMATIC) {
    return hasActiveCaller(tx, request);
  }
  const [grant] = await tx
    .select({ id: githubGrant.id })
    .from(githubGrant)
    .where(
      and(
        eq(githubGrant.id, caller.grantId),
        eq(githubGrant.userId, caller.reviewerId),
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
