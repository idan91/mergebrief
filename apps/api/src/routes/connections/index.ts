// `GET /api/instance-settings/connections`: the secrets the Instance holds
// for outside services, for an Operator on a browser session. The read goes
// through the store's `list` only, so this route holds no key and opens no
// secret.
import { ProductQueryIds } from "contract";
import type { Handler } from "hono";
import { createConnectionStore, type ConnectionStore } from "persistence";
import { HttpStatuses } from "types/http";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import type { AuthRouteDeps } from "../auth/session/types";
import { readConnections } from "./read-connections";

const NO_STORE = { "cache-control": "no-store" } as const;

function createReadConnectionsHandler(
  store: Pick<ConnectionStore, "list">,
): Handler<AuthzEnv> {
  return async (c) => {
    const view = await readConnections(store);

    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

export function connectionsRoute(deps: AuthRouteDeps): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const store = createConnectionStore(deps.handle);
  app.use("/", sessionLayer(deps), accessStampLayer());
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
  return app;
}
