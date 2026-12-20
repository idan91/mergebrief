import {
  ProductQueryIds,
  type CombinedEvidenceResponse,
  type CombinedHistoryResponse,
} from "contract";
import type { Context } from "hono";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
} from "persistence";
import { HttpStatuses } from "types/http";
import type { PullRequestEnv } from "../../../../access/types";
import {
  productRouter,
  type ProductRouter,
} from "../../../../product-operations/product-router";
import { BadRequest, NotFound } from "../../../../shared-errors/api-error";
import { wireIdSchema } from "../../../wire-bounds";
import { estimateCombined } from "./estimate-combined";
import { readAttempt, readResults, shapeCombined } from "./read-combined";
import { shapeAttempt } from "./request-combined";
import { createCombinedServices } from "./services";
import { resolveCombined } from "./resolve-combined";
import { combinedQuerySchema } from "./schemas";
import type { CombinedContext, CombinedRouteDeps } from "./types";

const NO_STORE = { "cache-control": "no-store" } as const;
const POLICY = {
  browserSessionOnly: false,
  requiresOperator: false,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: true,
} as const;

function parseId(raw: string | undefined) {
  const parsed = wireIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  return parsed.data;
}

async function requireReading(
  c: Context<PullRequestEnv>,
  ctx: CombinedContext,
) {
  const access = c.get("pullRequestAccess");
  const parsed = combinedQuerySchema.safeParse(c.req.queries());
  if (!parsed.success) {
    throw new BadRequest();
  }

  const span = parsed.data;
  const reading = await resolveCombined(ctx, access, span);
  if (!reading) {
    throw new NotFound();
  }
  return { access, reading, span };
}

export function combinedRoutes(
  deps: CombinedRouteDeps,
): ProductRouter<PullRequestEnv> {
  const app = productRouter<PullRequestEnv>();
  const store = createInstanceSettingsStore(deps.handle);
  const ctx: CombinedContext = {
    handle: deps.handle,
    combined:
      deps.combined ??
      (deps.combinedRoute?.enforcesInputLimit
        ? createCombinedServices(deps.handle, deps.combinedRoute)
        : undefined),
    settings: createInstanceSettingsReader(store),
  };

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_COMBINED },
    "/",
    async (c) => {
      const { access, reading } = await requireReading(c, ctx);
      const results = await readResults(ctx, access, reading);
      const response = shapeCombined(reading, results);
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_COMBINED_HISTORY },
    "/history",
    async (c) => {
      const { access, reading } = await requireReading(c, ctx);
      const results = await readResults(ctx, access, reading);
      const response: CombinedHistoryResponse = {
        results: results.map(({ answer: _answer, ...summary }) => summary),
      };
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_COMBINED_EVIDENCE },
    "/:resultId/evidence",
    async (c) => {
      const resultId = String(parseId(c.req.param("resultId")));
      const { access, reading } = await requireReading(c, ctx);
      const results = await readResults(ctx, access, reading);
      const result = results.find((item) => item.id === resultId);
      if (!result) {
        throw new NotFound();
      }
      const { id, ...details } = result;
      const response: CombinedEvidenceResponse = { resultId: id, ...details };
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.ESTIMATE_COMBINED },
    "/estimate",
    async (c) => {
      const { access, reading, span } = await requireReading(c, ctx);
      const response = await estimateCombined(ctx, access, reading, span);
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_COMBINED_REQUEST },
    "/requests/:id",
    async (c) => {
      const id = parseId(c.req.param("id"));
      const { access, reading } = await requireReading(c, ctx);
      const attempt = await readAttempt(ctx, access, reading, id);
      if (!attempt) {
        throw new NotFound();
      }
      const response = shapeAttempt(attempt);
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  return app;
}
