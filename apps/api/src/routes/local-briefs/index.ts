// The dev-only local Brief file surface: the generator's out dir, read behind
// the session layer. Declared in every environment so the catalog never
// varies; with no directory configured each path answers as an unmounted one,
// ahead of any session check. Composition only.
import { ProductQueryIds } from "contract";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import {
  createAbsentLocalBriefsHandlers,
  createLocalBriefsHandlers,
} from "./handler";
import type { LocalBriefsHandlers, LocalBriefsRouteDeps } from "./types";

const POLICY = {
  browserSessionOnly: false,
  requiresOperator: false,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: false,
} as const;

function declareLocalBriefQueries(
  app: ProductRouter<AuthzEnv>,
  handlers: LocalBriefsHandlers,
): void {
  app.query(
    { ...POLICY, id: ProductQueryIds.LIST_LOCAL_BRIEFS },
    "/",
    handlers.listLocalBriefs,
  );
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_LOCAL_BRIEF },
    "/:briefId",
    handlers.readLocalBrief,
  );
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_LOCAL_BRIEF_DIFFS },
    "/:briefId/diffs",
    handlers.readLocalBriefDiffs,
  );
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_LOCAL_COMPARISON_MARKS },
    "/:briefId/comparison-marks",
    handlers.readLocalComparisonMarks,
  );
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_LOCAL_REVISION_NARRATIVE },
    "/:briefId/revision-narrative",
    handlers.readLocalRevisionNarrative,
  );
}

export function localBriefsRoutes(
  deps: LocalBriefsRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const dir = deps.localBriefsDir;
  if (dir === undefined) {
    declareLocalBriefQueries(app, createAbsentLocalBriefsHandlers());
    return app;
  }

  app.use("*", sessionLayer(deps), accessStampLayer());
  declareLocalBriefQueries(app, createLocalBriefsHandlers({ dir }));
  return app;
}
