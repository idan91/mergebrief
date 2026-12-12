// A person looked up by exact login on the viewer's token. Only a person
// answers: nobody, an organization and a bot all read as no one there.
import { describe, expect, it } from "vitest";
import { createUserOctokit } from "../src/auth/oauth";
import { GitHubApiErrorCodes } from "../src/errors";
import { fetchPersonByLogin } from "../src/operations/person";
import { stubGitHubFetch, type StubResponse } from "./client/helpers";

const LEAKED_TOKEN = "ghu_PLANTED_VIEWER_TOKEN";

const CARA = {
  id: 501,
  login: "Cara",
  type: "User",
  name: "Cara Example",
  avatar_url: "https://avatars.example/u/501",
};

function lookUp(answer: StubResponse, login = "cara") {
  const stub = stubGitHubFetch(() => answer);
  const octokit = createUserOctokit("ghu_viewer", {
    throttle: false,
    retry: false,
    fetch: stub.fetch,
  });
  return { stub, result: fetchPersonByLogin(octokit, login) };
}

describe("fetchPersonByLogin", () => {
  it("answers the id, GitHub's casing of the login, the name and avatar", async () => {
    const { stub, result } = lookUp({ status: 200, body: CARA });

    expect(await result).toEqual({
      ok: true,
      value: {
        id: 501n,
        login: "Cara",
        name: "Cara Example",
        avatarUrl: "https://avatars.example/u/501",
      },
    });
    expect(stub.requests).toEqual([
      expect.objectContaining({ method: "GET", path: "/users/cara" }),
    ]);
  });

  it.each([[null], [""], ["   "]])(
    "leaves the name out when GitHub answers %j for it",
    async (name) => {
      const { result } = lookUp({ status: 200, body: { ...CARA, name } });

      const answered = await result;

      expect(answered.ok && answered.value).toEqual({
        id: 501n,
        login: "Cara",
        avatarUrl: "https://avatars.example/u/501",
      });
    },
  );

  it.each([["Organization"], ["Bot"], ["Mannequin"]])(
    "answers no one for a login that is a %s's",
    async (type) => {
      const { result } = lookUp({ status: 200, body: { ...CARA, type } });

      expect(await result).toEqual({ ok: true, value: undefined });
    },
  );

  it("answers no one when GitHub has nobody at the login", async () => {
    const { result } = lookUp({ status: 404, body: { message: "Not Found" } });

    expect(await result).toEqual({ ok: true, value: undefined });
  });

  it("sends a login's unsafe characters as one path segment", async () => {
    const { stub, result } = lookUp(
      { status: 404, body: { message: "Not Found" } },
      "a/../b?c",
    );

    await result;

    expect(stub.requests[0]?.path).toBe("/users/a%2F..%2Fb%3Fc");
    expect(stub.requests[0]?.search).toBe("");
  });

  it("refuses an answer that is not an account", async () => {
    const { result } = lookUp({ status: 200, body: { login: "cara" } });

    const answered = await result;

    expect(answered.ok || answered.error.code).toBe(
      GitHubApiErrorCodes.REQUEST_FAILED,
    );
  });

  it("answers a 403 as the sanitized error, without GitHub's text", async () => {
    const { result } = lookUp({
      status: 403,
      body: { message: `${LEAKED_TOKEN} refused` },
    });

    const answered = await result;

    expect(answered.ok || answered.error.code).toBe(
      GitHubApiErrorCodes.FORBIDDEN,
    );
    expect(JSON.stringify(answered)).not.toContain(LEAKED_TOKEN);
  });
});
