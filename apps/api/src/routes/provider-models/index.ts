// `/api/instance-settings/models`: the models a provider lists, for an
// Operator on a browser session to pick one. Both routes go through stored
// rows only: the read ranks the rows the worker stored, and Refresh queues
// the worker's check of the key in use. This process opens no key and never
// calls a provider. Neither route changes a setting, so neither asks for a
// fresh sign-in or the host passphrase.
import {
  ApiErrorCodes,
  ProductActionIds,
  ProductQueryIds,
  type ProviderModelsView,
} from "contract";
import type { Context, Handler } from "hono";
import {
  RecheckOutcomes,
  createConnectionStore,
  createProviderModelStore,
  type ConnectionStore,
  type ProviderModelStore,
} from "persistence";
import type { ProviderConnectionType } from "types/connections";
import { HttpStatuses } from "types/http";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import {
  stampAuditEntryKey,
  stampAuditTarget,
} from "../../product-operations/audit";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import {
  BadRequest,
  Conflict,
  NotFound,
  TooManyRequests,
} from "../../shared-errors/api-error";
import { RETRY_AFTER_HEADER } from "../../shared-errors/consts";
import { providerConnectionTypeSchema } from "../connections/schemas";
import { PROVIDER_MODELS_TARGET } from "./consts";
import { listModels } from "./list-models";
import { listModelsQuerySchema } from "./schemas";
import type { ProviderModelsRouteDeps } from "./types";

const NO_STORE = { "cache-control": "no-store" } as const;
const PROVIDER_PATH = "/:provider";
const REFRESH_PATH = "/:provider/refresh";

const OPERATOR_POLICY = {
  browserSessionOnly: true,
  requiresOperator: true,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: false,
} as const;

/** The provider the path names: one the instance can hold a key for. */
function readProvider(c: Context<AuthzEnv>): ProviderConnectionType {
  const parsed = providerConnectionTypeSchema.safeParse(
    c.req.param("provider"),
  );
  if (!parsed.success) {
    throw new NotFound();
  }
  return parsed.data;
}

function createListModelsHandler(
  store: Pick<ProviderModelStore, "list">,
): Handler<AuthzEnv> {
  return async (c) => {
    const provider = readProvider(c);
    const query = listModelsQuerySchema.safeParse(c.req.query());
    if (!query.success) {
      throw new BadRequest();
    }

    const view: ProviderModelsView = await listModels(store, provider, {
      text: query.data.q,
      offset: query.data.offset,
      limit: query.data.limit,
    });
    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

function createRefreshModelsHandler(
  store: Pick<ConnectionStore, "requestRecheck">,
  now: () => Date,
): Handler<AuthzEnv> {
  return async (c) => {
    const provider = readProvider(c);
    stampAuditTarget(c, PROVIDER_MODELS_TARGET);
    stampAuditEntryKey(c, provider);

    const request = await store.requestRecheck(provider, now());
    if (request.outcome === RecheckOutcomes.NO_CONNECTION) {
      throw new Conflict(ApiErrorCodes.PROVIDER_NOT_CONNECTED);
    }
    if (request.outcome === RecheckOutcomes.TOO_SOON) {
      if (request.retryAfterSeconds !== undefined) {
        c.header(RETRY_AFTER_HEADER, String(request.retryAfterSeconds));
      }
      throw new TooManyRequests(ApiErrorCodes.MODEL_REFRESH_TOO_SOON);
    }
    return c.body(null, HttpStatuses.ACCEPTED, NO_STORE);
  };
}

export function providerModelsRoute(
  deps: ProviderModelsRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const now = deps.now ?? (() => new Date());

  for (const path of [PROVIDER_PATH, REFRESH_PATH]) {
    app.use(path, sessionLayer(deps), accessStampLayer());
  }
  app.query(
    { id: ProductQueryIds.LIST_PROVIDER_MODELS, ...OPERATOR_POLICY },
    PROVIDER_PATH,
    createListModelsHandler(createProviderModelStore(deps.handle)),
  );
  app.action(
    { id: ProductActionIds.REFRESH_PROVIDER_MODELS, ...OPERATOR_POLICY },
    REFRESH_PATH,
    createRefreshModelsHandler(createConnectionStore(deps.handle), now),
  );
  return app;
}
