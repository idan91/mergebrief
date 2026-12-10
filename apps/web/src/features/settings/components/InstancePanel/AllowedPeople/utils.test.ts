import { ApiErrorCodes, type AllowedListsView } from "contract";
import { describe, expect, it } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import { AddSteps } from "./types";
import {
  checkLogin,
  explainLookupFailure,
  explainSaveFailure,
  findListBlock,
  pickFocusAfterRemoval,
  showFound,
  showProblem,
  startLookup,
  withEntryAdded,
  withEntryRemoved,
} from "./utils";

const LISTS: AllowedListsView = {
  revision: "7",
  users: [
    { id: "1", githubId: "4100", login: "cara" },
    { id: "2", githubId: "4200" },
    { id: "3", githubId: "4300", login: "dev" },
  ],
  accounts: [{ id: "9", githubId: "900", login: "acme" }],
};

const PERSON = {
  githubId: "5000",
  login: "octocat",
  avatarUrl: "https://a/5000",
};

function refuse(code: ApiError["code"], status: number): ApiError {
  return new ApiError(code, status, "/api/instance-settings/allowed/users");
}

describe("checkLogin", () => {
  it("passes a login GitHub could hold", () => {
    expect(checkLogin("octo-cat_1")).toBeUndefined();
  });

  it.each(["-octocat", "octo cat", "octo.cat", "o".repeat(101)])(
    "refuses %s before any request",
    (login) => {
      expect(checkLogin(login)).toEqual({
        key: "instance.people.problem.loginInvalid",
      });
    },
  );
});

describe("findListBlock", () => {
  it("lets an add through while the list has room", () => {
    expect(findListBlock(LISTS.users, undefined)).toBeUndefined();
    expect(findListBlock(LISTS.users, PERSON)).toBeUndefined();
  });

  it("holds the add of a person the list already has, by id", () => {
    const renamed = { ...PERSON, githubId: "4200", login: "new-name" };

    expect(findListBlock(LISTS.users, renamed)).toEqual({
      key: "instance.people.problem.alreadyListed",
      values: { login: "new-name" },
    });
  });

  it("holds every add once the list is full", () => {
    const full = Array.from({ length: 1000 }, (_, index) => ({
      id: String(index + 1),
      githubId: String(index + 10_000),
    }));

    expect(findListBlock(full, undefined)).toEqual({
      key: "instance.people.problem.listFull",
      values: { max: 1000 },
    });
  });
});

describe("the add flow's steps", () => {
  it("looks up under a token, then shows who was found", () => {
    expect(startLookup(3)).toEqual({ kind: AddSteps.LOOKING, token: 3 });
    expect(showFound(PERSON)).toEqual({ kind: AddSteps.FOUND, person: PERSON });
  });

  it("returns to typing with the reason nobody was found", () => {
    const problem = { key: "instance.people.problem.lookupFailed" } as const;

    expect(showProblem(problem)).toEqual({ kind: AddSteps.TYPING, problem });
  });

  it("keeps the found person beside the reason an add failed", () => {
    const problem = { key: "instance.people.problem.changed" } as const;

    expect(showFound(PERSON, problem)).toEqual({
      kind: AddSteps.FOUND,
      person: PERSON,
      problem,
    });
  });
});

describe("explainLookupFailure", () => {
  it("says nobody has the login on a 404", () => {
    const notice = explainLookupFailure(
      refuse(ApiErrorCodes.NOT_FOUND, 404),
      "ghost",
    );

    expect(notice).toEqual({
      key: "instance.people.problem.notFound",
      values: { login: "ghost" },
    });
  });

  it("says the login is malformed on a 400", () => {
    const notice = explainLookupFailure(
      refuse(ApiErrorCodes.INVALID_REQUEST, 400),
      "ghost",
    );

    expect(notice).toEqual({ key: "instance.people.problem.loginInvalid" });
  });

  it("says the lookup failed for anything else", () => {
    const upstream = refuse(ApiErrorCodes.GITHUB_UNAVAILABLE, 502);

    expect(explainLookupFailure(upstream, "ghost")).toEqual({
      key: "instance.people.problem.lookupFailed",
    });
    expect(explainLookupFailure(new TypeError("network"), "ghost")).toEqual({
      key: "instance.people.problem.lookupFailed",
    });
  });
});

describe("explainSaveFailure", () => {
  const named = { name: "cara" };

  it.each([
    [ApiErrorCodes.SETTING_CHANGED_SINCE_READ, 409, "changed"],
    [ApiErrorCodes.OPERATOR_ONLY, 403, "notOperator"],
    [ApiErrorCodes.HUMAN_ONLY, 403, "notOperator"],
    [ApiErrorCodes.UNAUTHORIZED, 401, "signedOut"],
    [ApiErrorCodes.SIGNED_OUT, 401, "signedOut"],
    [ApiErrorCodes.GITHUB_UNAVAILABLE, 502, "unconfirmed"],
  ] as const)("reads %s as its own line", (code, status, leaf) => {
    expect(explainSaveFailure(refuse(code, status), named).key).toBe(
      `instance.people.problem.${leaf}`,
    );
  });

  it("names the person a refused add already lists or cannot fit", () => {
    const exists = refuse(ApiErrorCodes.SETTING_ENTRY_EXISTS, 409);
    const full = refuse(ApiErrorCodes.SETTING_LIST_FULL, 409);

    expect(explainSaveFailure(exists, named)).toEqual({
      key: "instance.people.problem.alreadyListed",
      values: { login: "cara" },
    });
    expect(explainSaveFailure(full, named)).toEqual({
      key: "instance.people.problem.listFull",
      values: { max: 1000 },
    });
  });

  it("reads a 404 as a moved login on an add and a gone entry on a removal", () => {
    const missing = refuse(ApiErrorCodes.NOT_FOUND, 404);

    expect(explainSaveFailure(missing, named)).toEqual({
      key: "instance.people.problem.moved",
      values: { login: "cara" },
    });
    expect(explainSaveFailure(missing, { ...named, removal: true })).toEqual({
      key: "instance.people.problem.alreadyRemoved",
      values: { name: "cara" },
    });
  });

  it("cannot confirm a save the network dropped", () => {
    expect(explainSaveFailure(new TypeError("network"), named)).toEqual({
      key: "instance.people.problem.unconfirmed",
    });
  });
});

describe("the list as a save leaves it", () => {
  it("adds the saved entry to the people and moves the revision", () => {
    const entry = { id: "4", githubId: "5000", login: "octocat" };

    const next = withEntryAdded(LISTS, { revision: "8", entry });

    expect(next.revision).toBe("8");
    expect(next.users.map((user) => user.id)).toEqual(["1", "2", "3", "4"]);
    expect(next.accounts).toBe(LISTS.accounts);
  });

  it("drops the removed entry from the people and moves the revision", () => {
    const next = withEntryRemoved(LISTS, "2", "8");

    expect(next.revision).toBe("8");
    expect(next.users.map((user) => user.id)).toEqual(["1", "3"]);
  });
});

describe("pickFocusAfterRemoval", () => {
  it("lands on the next row, else the one before, else nowhere", () => {
    expect(pickFocusAfterRemoval(LISTS.users, "1")).toBe("2");
    expect(pickFocusAfterRemoval(LISTS.users, "3")).toBe("2");
    expect(pickFocusAfterRemoval([LISTS.users[0]!], "1")).toBeUndefined();
    expect(pickFocusAfterRemoval(LISTS.users, "404")).toBeUndefined();
  });
});
