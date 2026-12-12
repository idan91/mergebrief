import {
  ALLOWED_LOGIN_PATTERN,
  AllowedListBounds,
  type AllowedEntryAddedResponse,
  type AllowedEntryView,
  type AllowedListsView,
  type AllowedPersonView,
} from "contract";
import { HttpStatuses } from "types";
import type { Mutable } from "types/utils";

import { ApiError, ApiErrorCodes, isSignInRequired } from "@web/data/apiFetch";
import {
  LIST_CHANGED,
  LOGIN_INVALID,
  LOOKUP_FAILED,
  NOT_OPERATOR,
  SAVE_UNCONFIRMED,
  SIGNED_OUT,
} from "./consts";
import {
  AddSteps,
  type FoundFlow,
  type LookingFlow,
  type PeopleNotice,
  type TypingFlow,
} from "./types";

/** Why this login cannot be looked up, mirroring the route's own refusal; none when it can. */
export function checkLogin(login: string): PeopleNotice | undefined {
  return ALLOWED_LOGIN_PATTERN.test(login) ? undefined : LOGIN_INVALID;
}

function describeFullList(): PeopleNotice {
  return {
    key: "instance.people.problem.listFull",
    values: { max: AllowedListBounds.MAX_ENTRIES },
  };
}

function describeListed(login: string): PeopleNotice {
  return { key: "instance.people.problem.alreadyListed", values: { login } };
}

/**
 * Why the list as read cannot take an add, mirroring the save's own
 * refusals: it is full, or it already holds the found person's id.
 */
export function findListBlock(
  users: readonly AllowedEntryView[],
  found: AllowedPersonView | undefined,
): PeopleNotice | undefined {
  if (users.length >= AllowedListBounds.MAX_ENTRIES) {
    return describeFullList();
  }
  const listed =
    found !== undefined &&
    users.some((user) => user.githubId === found.githubId);
  return listed ? describeListed(found.login) : undefined;
}

export function startLookup(token: number): LookingFlow {
  return { kind: AddSteps.LOOKING, token };
}

export function showProblem(problem: PeopleNotice): TypingFlow {
  return { kind: AddSteps.TYPING, problem };
}

export function showFound(
  person: AllowedPersonView,
  problem?: PeopleNotice,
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
): PeopleNotice {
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

export interface RefusedSave {
  /** The person in words: the login of an add, the row's name of a removal. */
  readonly name: string;
  readonly removal?: boolean;
}

function explainMissing(save: RefusedSave): PeopleNotice {
  if (save.removal === true) {
    return {
      key: "instance.people.problem.alreadyRemoved",
      values: { name: save.name },
    };
  }
  return { key: "instance.people.problem.moved", values: { login: save.name } };
}

/** Why a save was refused, or that nobody can tell whether it landed. A sign-in too old never reaches here. */
export function explainSaveFailure(
  error: unknown,
  save: RefusedSave,
): PeopleNotice {
  if (!(error instanceof ApiError)) {
    return SAVE_UNCONFIRMED;
  }
  if (isSignInRequired(error.code)) {
    return SIGNED_OUT;
  }
  switch (error.code) {
    case ApiErrorCodes.SETTING_CHANGED_SINCE_READ: {
      return LIST_CHANGED;
    }
    case ApiErrorCodes.SETTING_ENTRY_EXISTS: {
      return describeListed(save.name);
    }
    case ApiErrorCodes.SETTING_LIST_FULL: {
      return describeFullList();
    }
    case ApiErrorCodes.OPERATOR_ONLY:
    case ApiErrorCodes.HUMAN_ONLY: {
      return NOT_OPERATOR;
    }
    default: {
      return error.status === HttpStatuses.NOT_FOUND
        ? explainMissing(save)
        : SAVE_UNCONFIRMED;
    }
  }
}

/** The lists as a saved add leaves them, at the revision the save answered. */
export function withEntryAdded(
  lists: AllowedListsView,
  answer: AllowedEntryAddedResponse,
): AllowedListsView {
  return {
    ...lists,
    revision: answer.revision,
    users: [...lists.users, answer.entry],
  };
}

/** The lists as a saved removal leaves them, at the revision the save answered. */
export function withEntryRemoved(
  lists: AllowedListsView,
  entryId: string,
  revision: string,
): AllowedListsView {
  return {
    ...lists,
    revision,
    users: lists.users.filter((user) => user.id !== entryId),
  };
}

/** The row whose Remove takes focus once `entryId` is gone: the next, else the one before; none sends focus to the form. */
export function pickFocusAfterRemoval(
  users: readonly AllowedEntryView[],
  entryId: string,
): string | undefined {
  const index = users.findIndex((user) => user.id === entryId);
  if (index === -1) {
    return undefined;
  }
  const neighbour = users[index + 1] ?? users[index - 1];
  return neighbour?.id;
}
