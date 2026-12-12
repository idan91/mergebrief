import { ALLOWED_LOGIN_PATTERN, type AllowedPersonView } from "contract";
import { HttpStatuses } from "types";
import type { Mutable } from "types/utils";

import { ApiError } from "@web/data/apiFetch";
import type { ListNotice } from "../allowed-lists/types";
import { LOGIN_INVALID, LOOKUP_FAILED } from "./consts";
import {
  AddSteps,
  type FoundFlow,
  type LookingFlow,
  type TypingFlow,
} from "./types";

/** Why this login cannot be looked up, mirroring the route's own refusal; none when it can. */
export function checkLogin(login: string): ListNotice | undefined {
  return ALLOWED_LOGIN_PATTERN.test(login) ? undefined : LOGIN_INVALID;
}

export function startLookup(token: number): LookingFlow {
  return { kind: AddSteps.LOOKING, token };
}

export function showProblem(problem: ListNotice): TypingFlow {
  return { kind: AddSteps.TYPING, problem };
}

export function showFound(
  person: AllowedPersonView,
  problem?: ListNotice,
): FoundFlow {
  const found: Mutable<FoundFlow> = { kind: AddSteps.FOUND, person };
  if (problem !== undefined) {
    found.problem = problem;
  }
  return found;
}

/** Why a lookup found nobody to confirm. */
export function explainLookupFailure(
  error: unknown,
  login: string,
): ListNotice {
  if (!(error instanceof ApiError)) {
    return LOOKUP_FAILED;
  }
  if (error.status === HttpStatuses.NOT_FOUND) {
    return { key: "instance.people.problem.notFound", values: { login } };
  }
  if (error.status === HttpStatuses.BAD_REQUEST) {
    return LOGIN_INVALID;
  }
  return LOOKUP_FAILED;
}
