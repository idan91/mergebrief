// The accounts the App is installed on, read on the App's own JWT.
import { describe, expect, it } from "vitest";
import { GitHubApiErrorCodes } from "../src/errors";
import { listAppInstallationAccounts } from "../src/operations/app-installations";
import {
  makeApp,
  stubGitHubFetch,
  type RouteHandler,
  type StubResponse,
} from "./client/helpers";

const PAGE_SIZE = 100;
const SHORT_DEADLINE_MS = 50;
/** Room past the read's own budget, still short of the production deadline. */
const TEST_SLACK_MS = 2_000;

function listAccounts(route: RouteHandler, deadlineMs?: number) {
  const stub = stubGitHubFetch(route);
  const options = deadlineMs === undefined ? {} : { deadlineMs };
  return { stub, result: listAppInstallationAccounts(makeApp(stub), options) };
}

function answerPage(body: unknown): StubResponse {
  return { status: 200, body };
}

function makeFullPage(firstId: number): unknown[] {
  return Array.from({ length: PAGE_SIZE }, (_unused, index) => ({
    id: firstId + index,
    account: { id: firstId + index, login: `org-${firstId + index}` },
  }));
}

describe("listAppInstallationAccounts", () => {
  it("lists each installation's user or organization, on the App's JWT", async () => {
    const { stub, result } = listAccounts(() =>
      answerPage([
        {
          id: 1,
          account: {
            id: 9001,
            login: "acme",
            avatar_url: "https://avatars.example/o/9001",
          },
        },
        { id: 2, account: { id: 502, login: "bob" } },
      ]),
    );

    expect(await result).toEqual({
      ok: true,
      value: [
        {
          id: 9001n,
          login: "acme",
          avatarUrl: "https://avatars.example/o/9001",
        },
        { id: 502n, login: "bob" },
      ],
    });
    expect(stub.requests).toEqual([
      expect.objectContaining({ method: "GET", path: "/app/installations" }),
    ]);
    expect(stub.requests[0]?.authorization).toMatch(/^bearer /i);
  });

  it("leaves out an enterprise and an account that is gone", async () => {
    const { result } = listAccounts(() =>
      answerPage([
        { id: 1, account: { slug: "big-co" } },
        { id: 2, account: null },
        { id: 3, account: { id: 9001, login: "acme" } },
      ]),
    );

    expect(await result).toEqual({
      ok: true,
      value: [{ id: 9001n, login: "acme" }],
    });
  });

  it("reads on past a full page until a short one", async () => {
    const { stub, result } = listAccounts((request) => {
      const page = new URLSearchParams(request.search).get("page");
      if (page === "1") {
        return answerPage(makeFullPage(1));
      }
      return answerPage([{ id: 500, account: { id: 500, login: "last" } }]);
    });

    const answered = await result;

    expect(answered.ok && answered.value).toHaveLength(PAGE_SIZE + 1);
    expect(answered.ok && answered.value.at(-1)).toEqual({
      id: 500n,
      login: "last",
    });
    expect(stub.requests).toHaveLength(2);
  });

  it("refuses the whole list when a page is off shape", async () => {
    const { result } = listAccounts(() => answerPage({ installations: [] }));

    const answered = await result;

    expect(answered.ok || answered.error.code).toBe(
      GitHubApiErrorCodes.REQUEST_FAILED,
    );
  });

  it("answers a 401 as the sanitized error", async () => {
    const { result } = listAccounts(() => ({
      status: 401,
      body: { message: "ghs_PLANTED refused" },
    }));

    const answered = await result;

    expect(answered).toEqual({
      ok: false,
      error: {
        code: GitHubApiErrorCodes.UNAUTHORIZED,
        status: 401,
        message:
          "failed to list app installation accounts: GitHub API returned status 401",
      },
    });
  });

  it(
    "fails instead of waiting when GitHub does not answer in time",
    async () => {
      const { result } = listAccounts(() => undefined, SHORT_DEADLINE_MS);

      const answered = await result;

      expect(answered.ok || answered.error.code).toBe(
        GitHubApiErrorCodes.REQUEST_FAILED,
      );
    },
    SHORT_DEADLINE_MS + TEST_SLACK_MS,
  );
});
