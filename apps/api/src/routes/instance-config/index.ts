// `GET /api/instance-config`: every Instance config key, its value in effect
// and where it lives, for the Instance's Operators only. Mounted outside
// `/api/auth`, so an API token reaches it as a session does.
import { ProductQueryIds } from "contract";
import type { Provider } from "generators/generator-config";
import { listRunnableProviders } from "generators/generator-settings";
import {
  loadInstanceConfig,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import type { Handler } from "hono";
import { createConnectionStore } from "persistence";
import { HttpStatuses } from "types/http";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import { createFixedAllowedAccess } from "../../instance-settings/allowed-access";
import type { SettingValuesSource } from "../../instance-settings/setting-values";
import type { SettingsPassphrase } from "../../instance-settings/settings-passphrase";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import type { AuthRouteDeps } from "../auth/session/types";
import {
  readInstanceConfig,
  type ReadInstanceConfigDeps,
} from "./read-instance-config";

const NO_STORE = { "cache-control": "no-store" } as const;
const NOBODY_ALLOWED = createFixedAllowedAccess({
  users: new Set(),
  accounts: new Set(),
});

export interface InstanceConfigRouteDeps extends AuthRouteDeps {
  /** The whole file as boot read it; omitted = the zero-config defaults. */
  readonly instanceConfig?: LoadedInstanceConfig;
  /** Read only for whether it is set. */
  readonly settingsPassphrase?: SettingsPassphrase | undefined;
  /** The daily cap and the draft wait as the Instance settings hold them. */
  readonly settingValues: SettingValuesSource;
  /** The provider key variables the environment sets, by name; omitted = none. */
  readonly providerKeyVariables?: ReadonlySet<string> | undefined;
  /** The generator providers this Instance can run; omitted = every provider. */
  readonly generatorProviders?: readonly Provider[] | undefined;
}

function readZeroConfig(): LoadedInstanceConfig {
  const loaded = loadInstanceConfig(null);
  if (!loaded.ok) {
    throw new Error("the zero-config Instance config failed to load");
  }
  return loaded.value;
}

function createReadInstanceConfigHandler(
  deps: ReadInstanceConfigDeps,
): Handler<AuthzEnv> {
  return async (c) => {
    const view = await readInstanceConfig(deps);

    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

export function instanceConfigRoute(
  deps: InstanceConfigRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const readDeps: ReadInstanceConfigDeps = {
    instanceConfig: deps.instanceConfig ?? readZeroConfig(),
    allowedAccess: deps.allowedAccess ?? NOBODY_ALLOWED,
    settingValues: deps.settingValues,
    hasSettingsPassphrase: deps.settingsPassphrase !== undefined,
    connections: createConnectionStore(deps.handle),
    providerKeyVariables: deps.providerKeyVariables ?? new Set(),
    generatorProviders:
      deps.generatorProviders ?? listRunnableProviders(undefined),
  };
  app.use("/", sessionLayer(deps), accessStampLayer());
  app.query(
    {
      id: ProductQueryIds.READ_INSTANCE_CONFIG,
      browserSessionOnly: true,
      requiresOperator: true,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: false,
    },
    "/",
    createReadInstanceConfigHandler(readDeps),
  );
  return app;
}
