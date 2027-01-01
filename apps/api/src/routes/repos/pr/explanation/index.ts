import {
  EXPECTED_VIEWER_HEADER,
  ApiErrorCodes,
  ProductActionIds,
  ProductQueryIds,
  type ExplanationEvidenceResponse,
  type ExplanationHistoryResponse,
  type ExplanationResponse,
} from "contract";
import type { Context, Handler } from "hono";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
} from "persistence";
import { HttpStatuses } from "types/http";
import {
  throwInstanceAccessFailure,
  type InstanceAccessCheck,
} from "../../../../access/instance-access";
import type { AccessFooting, PullRequestEnv } from "../../../../access/types";
import { stampAuditTarget } from "../../../../product-operations/audit";
import {
  productRouter,
  type ProductRouter,
} from "../../../../product-operations/product-router";
import {
  BadRequest,
  Conflict,
  Forbidden,
  NotFound,
} from "../../../../shared-errors/api-error";
import { createTtlCache } from "../../../ttl-cache";
import { wireIdSchema } from "../../../wire-bounds";
import { resolveFreshRepositoryError } from "../../logic/fresh-repository";
import { checkReviewer } from "../session/logic/write-seam";
import { estimateExplanation } from "./estimate-explanation";
import {
  isAutomaticDue,
  readAttempt,
  readRequestStatus,
  readResults,
  shapeExplanation,
} from "./read-explanation";
import { requestExplanation, shapeAttempt } from "./request-explanation";
import { createExplanationServices } from "./services";
import {
  resolveExplanation,
  resolveExplanationTarget,
} from "./resolve-explanation";
import { explanationQuerySchema, requestExplanationSchema } from "./schemas";
import type {
  ExplanationContext,
  ExplanationRouteDeps,
  MergedExplanationHeads,
  RequestFailure,
} from "./types";

const MERGED_HEAD_CACHE_MAX_ENTRIES = 2_000;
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

function parseExplanationQuery(c: Context<PullRequestEnv>) {
  if (
    c.req.header(EXPECTED_VIEWER_HEADER) !== undefined ||
    c.req.method === "POST"
  ) {
    checkReviewer(c);
  }
  const access = c.get("pullRequestAccess");
  const parsed = explanationQuerySchema.safeParse(c.req.queries());
  if (!parsed.success) {
    throw new BadRequest();
  }

  return { access, span: parsed.data };
}

async function requireReading(
  c: Context<PullRequestEnv>,
  ctx: ExplanationContext,
) {
  const { access, span } = parseExplanationQuery(c);
  const reading = await resolveExplanation(ctx, access, span);
  if (!reading) {
    throw new NotFound();
  }
  return { access: { ...access, row: reading.row }, reading, span };
}

function throwRequestFailure(
  failure: RequestFailure,
  footing: AccessFooting,
): never {
  switch (failure) {
    case "stale":
      throw new Conflict(ApiErrorCodes.PR_CHANGED_SINCE_READ);
    case "expired":
      throw new Conflict(ApiErrorCodes.EXPLANATION_ESTIMATE_EXPIRED);
    case "disabled":
      throw new Forbidden();
    case "denied":
      throw new NotFound();
    case "invalid":
      throw new BadRequest();
    default:
      throw resolveFreshRepositoryError(failure.error, footing);
  }
}

function createRequestHandler(
  ctx: ExplanationContext,
  instanceAccess: InstanceAccessCheck,
): Handler<PullRequestEnv> {
  return async (c) => {
    const raw: unknown = await c.req.json().catch(() => undefined);
    const parsed = requestExplanationSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequest();
    }

    const { access, reading, span } = await requireReading(c, ctx);
    stampAuditTarget(c, "pull_request", reading.target.pullRequestId);
    if (reading.verificationFailure) {
      throw resolveFreshRepositoryError(
        reading.verificationFailure,
        access.footing,
      );
    }
    if (!reading.current) {
      throw new Conflict(ApiErrorCodes.PR_CHANGED_SINCE_READ);
    }
    if (!reading.canRequest || !ctx.explanation) {
      throw new Forbidden();
    }

    const allowed = await instanceAccess.check(access);
    if (!allowed.ok) {
      throwInstanceAccessFailure(allowed.error);
    }

    const submitted = await requestExplanation(
      ctx.explanation,
      access,
      reading,
      span,
      parsed.data.quoteId,
    );
    if (!submitted.ok) {
      throwRequestFailure(submitted.error, access.footing);
    }

    const response = {
      ...shapeAttempt(submitted.value),
      disposition: submitted.value.disposition,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

export function createExplanationContext(
  deps: ExplanationRouteDeps,
): ExplanationContext {
  const store = createInstanceSettingsStore(deps.handle);
  const mergedHeads: MergedExplanationHeads = createTtlCache(
    MERGED_HEAD_CACHE_MAX_ENTRIES,
  );
  return {
    handle: deps.handle,
    explanation:
      deps.explanation ??
      (deps.explanationRoute
        ? createExplanationServices(
            deps.handle,
            deps.explanationRoute,
            mergedHeads,
          )
        : undefined),
    settings: createInstanceSettingsReader(store),
    mergedHeads,
  };
}

export function explanationRoutes(
  ctx: ExplanationContext,
  instanceAccess: InstanceAccessCheck,
): ProductRouter<PullRequestEnv> {
  const app = productRouter<PullRequestEnv>();
  app.query(
    { ...POLICY, id: ProductQueryIds.READ_EXPLANATION },
    "/",
    async (c) => {
      const { access, reading } = await requireReading(c, ctx);
      const [results, attempt] = await Promise.all([
        readResults(ctx, access, reading),
        readAttempt(ctx, access, reading),
      ]);
      const view = shapeExplanation(reading, results);
      if (attempt) {
        const running = { ...view, attempt: shapeAttempt(attempt) };
        return c.json(running, HttpStatuses.OK, NO_STORE);
      }
      const awaitsAutomatic =
        !view.result && (await isAutomaticDue(ctx, access, reading));
      const response: ExplanationResponse = awaitsAutomatic
        ? { ...view, awaitsAutomatic }
        : view;
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_EXPLANATION_HISTORY },
    "/history",
    async (c) => {
      const { access, reading } = await requireReading(c, ctx);
      const results = await readResults(ctx, access, reading);
      const response: ExplanationHistoryResponse = {
        results: results.map(({ answer: _answer, ...summary }) => summary),
      };
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_EXPLANATION_EVIDENCE },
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
      const response: ExplanationEvidenceResponse = {
        resultId: id,
        ...details,
      };
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.ESTIMATE_EXPLANATION },
    "/estimate",
    async (c) => {
      const { access, reading, span } = await requireReading(c, ctx);
      const response = await estimateExplanation(ctx, access, reading, span);
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.query(
    { ...POLICY, id: ProductQueryIds.READ_EXPLANATION_REQUEST },
    "/requests/:id",
    async (c) => {
      const id = parseId(c.req.param("id"));
      const { access, span } = parseExplanationQuery(c);
      const target = await resolveExplanationTarget(ctx, access, span);
      if (!target) {
        throw new NotFound();
      }
      const attempt = await readRequestStatus(ctx, access, target, id);
      if (!attempt) {
        throw new NotFound();
      }
      const response = shapeAttempt(attempt);
      return c.json(response, HttpStatuses.OK, NO_STORE);
    },
  );

  app.action(
    { ...POLICY, id: ProductActionIds.REQUEST_EXPLANATION },
    "/requests",
    createRequestHandler(ctx, instanceAccess),
  );
  return app;
}
