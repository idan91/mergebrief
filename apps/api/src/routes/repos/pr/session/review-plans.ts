import {
  type ClearReviewPlanResponse,
  type ReadReviewPlansResponse,
  type SetReviewPlanResponse,
} from "contract";
import type { Context, Handler } from "hono";
import { ReviewPlanTargetKinds } from "types/reviews";
import { HttpStatuses } from "types/http";
import type { PullRequestEnv } from "../../../../access/types";
import { BadRequest, NotFound } from "../../../../shared-errors/api-error";
import { AuthChannels, type AuthRouteDeps } from "../../../auth/session/types";
import { readResults } from "../explanation/read-explanation";
import { resolveExplanation } from "../explanation/resolve-explanation";
import { explanationQuerySchema } from "../explanation/schemas";
import type { ExplanationContext } from "../explanation/types";
import { checkReviewer, resolveSessionWrite } from "./logic/write-seam";
import { throwSessionWriteFailure } from "./logic/wire-failures";

import { clearPlanSchema, setPlanSchema, planIdSchema } from "./schemas";

const NO_STORE = { "cache-control": "no-store" } as const;

export function readPlans(deps: AuthRouteDeps): Handler<PullRequestEnv> {
  return async (c) => {
    checkReviewer(c);
    const { work } = await resolveSessionWrite(deps, c);
    const result = await work.listPlans();
    if (!result.ok) {
      throwSessionWriteFailure(result.error);
    }
    const body: ReadReviewPlansResponse = { plans: result.value };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

async function authorizeOutcome(
  c: Context<PullRequestEnv>,
  ctx: ExplanationContext,
  id: string,
) {
  const span = explanationQuerySchema.safeParse(c.req.queries());
  if (!span.success) {
    throw new BadRequest();
  }
  const access = c.get("pullRequestAccess");
  const reading = await resolveExplanation(ctx, access, span.data);
  if (!reading?.current) {
    throw new NotFound();
  }
  const [result] = await readResults(ctx, access, reading);
  const [resultId] = id.split(":");
  if (!result?.current || result.id !== resultId) {
    throw new NotFound();
  }
  return { authorizedResultId: result.id };
}

export function setPlan(
  deps: AuthRouteDeps,
  explanation: ExplanationContext,
): Handler<PullRequestEnv> {
  return async (c) => {
    checkReviewer(c);
    const id = planIdSchema.safeParse(c.req.param("id"));
    const input = setPlanSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!id.success || !input.success) {
      throw new BadRequest();
    }
    const { work } = await resolveSessionWrite(deps, c);
    const { session } = c.get("pullRequestAccess");
    const login = session.reviewerLogin;
    const recorded = login ? { recorder: login } : {};
    const attribution =
      login && session.channel === AuthChannels.COOKIE
        ? { ...recorded, decisionMaker: login }
        : recorded;
    const selected = input.data;
    const outcome =
      "target" in selected &&
      selected.target.kind === ReviewPlanTargetKinds.OUTCOME;
    const authorization = outcome
      ? await authorizeOutcome(c, explanation, selected.target.id)
      : {};
    const result = await work.setPlan({
      ...authorization,
      id: id.data,
      ...input.data,
      attribution,
    });
    if (!result.ok) {
      throwSessionWriteFailure(result.error);
    }
    const body: SetReviewPlanResponse = { plan: result.value };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

export function clearPlan(deps: AuthRouteDeps): Handler<PullRequestEnv> {
  return async (c) => {
    checkReviewer(c);
    const id = planIdSchema.safeParse(c.req.param("id"));
    const input = clearPlanSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!id.success || !input.success) {
      throw new BadRequest();
    }
    const { work } = await resolveSessionWrite(deps, c);
    const result = await work.clearPlan({ id: id.data, ...input.data });
    if (!result.ok) {
      throwSessionWriteFailure(result.error);
    }
    const body: ClearReviewPlanResponse = { version: result.value };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}
