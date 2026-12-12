import { ApiErrorCodes } from "contract";
import { describe, expect, it } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import { AddSteps } from "./types";
import {
  checkLogin,
  explainLookupFailure,
  showFound,
  showProblem,
  startLookup,
} from "./utils";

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
    const problem = { key: "instance.allowed.problem.changed" } as const;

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
