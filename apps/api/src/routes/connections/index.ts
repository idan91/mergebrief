// `/api/instance-settings/connections`: the secrets the Instance holds for
// outside services, for an Operator on a browser session. The read goes
// through the store's `list` only. A save seals the secret as a `pending`
// row and queues its check; this process seals and never opens, so the
// worker is the only one that sends a secret anywhere. Every write is a
// loosening change and follows the settings save rules.
import {
  ApiErrorCodes,
  ProductActionIds,
  ProductQueryIds,
  type ConnectionsView,
  type SaveConnectionBody,
} from "contract";
import type { GeneratorConfig } from "generators/generator-config";
import { defaultGeneratorConfig } from "generators/generator-config";
import type { Context, Handler } from "hono";
import {
  DEFAULT_SETTINGS_KEY_REF,
  createConnectionStore,
  createInstanceSettingsStore,
  type ConnectionStore,
} from "persistence";
import type { ConnectionType } from "types/connections";
import { HttpStatuses } from "types/http";
import { SaveEffects } from "types/instance-settings";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import { refuseDisallowedSave } from "../../instance-settings";
import type { SaveSettingDeps } from "../../instance-settings/types";
import {
  stampAuditChange,
  stampAuditEntryKey,
  stampAuditSetting,
  stampAuditTarget,
} from "../../product-operations/audit";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import {
  BadRequest,
  InternalError,
  NotFound,
} from "../../shared-errors/api-error";
import {
  CONNECTIONS_SETTING_KEY,
  CONNECTION_TARGET,
  ConnectionChanges,
  type ConnectionChange,
} from "./consts";
import { readConnections, toConnectionView } from "./read-connections";
import { removeConnection } from "./remove-connection";
import {
  readSaveTarget,
  SaveTargetRefusals,
  type SaveTarget,
} from "./logic/save-target";
import { saveConnection, type SaveConnectionDeps } from "./save-connection";
import { connectionTypeSchema, saveConnectionBodySchema } from "./schemas";
import type { ConnectionsRouteDeps } from "./types";

const NO_STORE = { "cache-control": "no-store" } as const;
const TYPE_PATH = "/:type";

const OPERATOR_POLICY = {
  browserSessionOnly: true,
  requiresOperator: true,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: false,
} as const;

interface RouteContext {
  readonly store: ConnectionStore;
  readonly saveDeps: SaveSettingDeps;
  readonly sealDeps: SaveConnectionDeps;
  /** The file's generator block, which names where a provider's key is sent. */
  readonly fileGenerator: GeneratorConfig;
}

function createReadConnectionsHandler(
  store: Pick<ConnectionStore, "list">,
): Handler<AuthzEnv> {
  return async (c) => {
    const view = await readConnections(store);

    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

/**
 * The type the path names, with the audit row stamped for it before any
 * rule runs, so a refused write's row names the type too.
 */
function readConnectionType(c: Context<AuthzEnv>): ConnectionType {
  const parsed = connectionTypeSchema.safeParse(c.req.param("type"));
  if (!parsed.success) {
    throw new NotFound();
  }
  stampAuditSetting(c, CONNECTIONS_SETTING_KEY);
  stampAuditEntryKey(c, parsed.data);
  stampAuditTarget(c, CONNECTION_TARGET);
  return parsed.data;
}

/** What the save seals and where. No refusal repeats anything the body held. */
async function readTarget(
  c: Context<AuthzEnv>,
  type: ConnectionType,
  fileGenerator: GeneratorConfig,
): Promise<SaveTarget> {
  const raw: unknown = await c.req.json().catch(() => undefined);
  const parsed = saveConnectionBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  const body: SaveConnectionBody = parsed.data;
  const target = readSaveTarget(type, body, fileGenerator);
  if (target.ok) {
    return target.value;
  }
  if (target.error === SaveTargetRefusals.INVALID_REQUEST) {
    throw new BadRequest();
  }
  throw new BadRequest(target.error);
}

function refuseDisallowedWrite(
  c: Context<AuthzEnv>,
  route: RouteContext,
): Promise<void> {
  return refuseDisallowedSave(
    c,
    route.saveDeps,
    CONNECTIONS_SETTING_KEY,
    SaveEffects.LOOSENING,
  );
}

function createSaveConnectionHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const type = readConnectionType(c);
    const target = await readTarget(c, type, route.fileGenerator);
    await refuseDisallowedWrite(c, route);

    const saved = await saveConnection(route.sealDeps, {
      type,
      target,
      setBy: c.get("session").reviewerId,
    });
    if (!saved.ok) {
      // The log names the variable an operator sets; the answer names none.
      c.get("logger").error("a Connection's secret could not be sealed", {
        evt: "connection.seal.fail",
        connectionType: type,
        keyRef: route.sealDeps.keyRef,
        code: saved.error.code,
      });
      throw new InternalError(ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE);
    }

    const change: ConnectionChange = saved.value.replacesLive
      ? ConnectionChanges.REPLACED
      : ConnectionChanges.CONNECTED;
    stampAuditChange(c, change);
    const view = toConnectionView(saved.value.connection);
    return c.json(view, HttpStatuses.ACCEPTED, NO_STORE);
  };
}

function createRemoveConnectionHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const type = readConnectionType(c);
    await refuseDisallowedWrite(c, route);

    const removed = await removeConnection(route.store, type);
    if (!removed.ok) {
      throw new NotFound();
    }

    stampAuditChange(c, ConnectionChanges.REMOVED);
    const view: ConnectionsView = await readConnections(route.store);
    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

export function connectionsRoute(
  deps: ConnectionsRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const store = createConnectionStore(deps.handle);
  const route: RouteContext = {
    store,
    saveDeps: {
      store: createInstanceSettingsStore(deps.handle),
      now: deps.now ?? (() => new Date()),
      passphrase: deps.settingsPassphrase,
    },
    sealDeps: {
      store,
      keyProvider: deps.auth.keyProvider,
      keyRef: deps.settingsKeyRef ?? DEFAULT_SETTINGS_KEY_REF,
    },
    fileGenerator:
      deps.instanceConfig?.config.generator ?? defaultGeneratorConfig,
  };

  for (const path of ["/", TYPE_PATH]) {
    app.use(path, sessionLayer(deps), accessStampLayer());
  }
  app.query(
    {
      id: ProductQueryIds.READ_CONNECTIONS,
      browserSessionOnly: true,
      requiresOperator: true,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: false,
    },
    "/",
    createReadConnectionsHandler(store),
  );
  app.action(
    { id: ProductActionIds.SAVE_CONNECTION, ...OPERATOR_POLICY },
    TYPE_PATH,
    createSaveConnectionHandler(route),
  );
  app.action(
    { id: ProductActionIds.REMOVE_CONNECTION, ...OPERATOR_POLICY },
    TYPE_PATH,
    createRemoveConnectionHandler(route),
  );
  return app;
}
