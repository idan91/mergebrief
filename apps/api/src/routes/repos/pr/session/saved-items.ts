import {
  type ClearSavedItemResponse,
  type ReadSavedItemsResponse,
  type SetSavedItemResponse,
} from "contract";
import type { Context, Handler } from "hono";
import { SavedItemTargetKinds } from "types/reviews";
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

import {
  clearSavedItemSchema,
  setSavedItemSchema,
  savedItemIdSchema,
} from "./schemas";

const NO_STORE = { "cache-control": "no-store" } as const;

export function readSavedItems(deps: AuthRouteDeps): Handler<PullRequestEnv> {
  return async (c) => {
    checkReviewer(c);
    const { work } = await resolveSessionWrite(deps, c);
    const result = await work.listSavedItems();
    if (!result.ok) {
      throwSessionWriteFailure(result.error);
    }
    const body: ReadSavedItemsResponse = { items: result.value };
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

export function setSavedItem(
  deps: AuthRouteDeps,
  explanation: ExplanationContext,
): Handler<PullRequestEnv> {
  return async (c) => {
    checkReviewer(c);
    const id = savedItemIdSchema.safeParse(c.req.param("id"));
    const input = setSavedItemSchema.safeParse(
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
      selected.target.kind === SavedItemTargetKinds.OUTCOME;
    const authorization = outcome
      ? await authorizeOutcome(c, explanation, selected.target.id)
      : {};
    const result = await work.setSavedItem({
      ...authorization,
      id: id.data,
      ...input.data,
      attribution,
    });
    if (!result.ok) {
      throwSessionWriteFailure(result.error);
    }
    const body: SetSavedItemResponse = { item: result.value };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

export function clearSavedItem(deps: AuthRouteDeps): Handler<PullRequestEnv> {
  return async (c) => {
    checkReviewer(c);
    const id = savedItemIdSchema.safeParse(c.req.param("id"));
    const input = clearSavedItemSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!id.success || !input.success) {
      throw new BadRequest();
    }
    const { work } = await resolveSessionWrite(deps, c);
    const result = await work.clearSavedItem({ id: id.data, ...input.data });
    if (!result.ok) {
      throwSessionWriteFailure(result.error);
    }
    const body: ClearSavedItemResponse = { version: result.value };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}
