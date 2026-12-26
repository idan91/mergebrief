import {
  EXPECTED_VIEWER_HEADER,
  type ClearReviewPlanResponse,
  type ReadReviewPlansResponse,
  type SetReviewPlanResponse,
} from "contract";
import type { Context, Handler } from "hono";
import { HttpStatuses } from "types/http";
import type { PullRequestEnv } from "../../../../access/types";
import { BadRequest, NotFound } from "../../../../shared-errors/api-error";
import { AuthChannels, type AuthRouteDeps } from "../../../auth/session/types";
import { throwSessionWriteFailure } from "./logic/wire-failures";
import { resolveSessionWrite } from "./logic/write-seam";
import { clearPlanSchema, setPlanSchema, planIdSchema } from "./schemas";

const NO_STORE = { "cache-control": "no-store" } as const;

function checkReviewer(c: Context<PullRequestEnv>): void {
  const { session } = c.get("pullRequestAccess");
  const expected = c.req.header(EXPECTED_VIEWER_HEADER);
  if (
    session.channel === AuthChannels.COOKIE &&
    expected !== String(session.reviewerId)
  ) {
    throw new NotFound();
  }
}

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

export function setPlan(deps: AuthRouteDeps): Handler<PullRequestEnv> {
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
    const result = await work.setPlan({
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
