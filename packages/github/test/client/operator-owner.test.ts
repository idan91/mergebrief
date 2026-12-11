import { describe, expect, it } from "vitest";
import {
  isTokenRefusal,
  readOperatorTokenOwner,
} from "../../src/client/operator-owner";
import {
  makeOctokitFactory,
  requireOperatorToken,
  requireReviewerId,
  stubGitHubFetch,
  type RouteHandler,
  type StubResponse,
} from "./helpers";

const OPERATOR = "ghp_operator_owner";
const OWNER_ID = 583231;
const OWNER_BODY = { id: OWNER_ID, login: "octocat" };

function readWith(route: RouteHandler) {
  return readOperatorTokenOwner(requireOperatorToken(OPERATOR), {
    octokitFactory: makeOctokitFactory(stubGitHubFetch(route)),
  });
}

describe("readOperatorTokenOwner", () => {
  it("answers the account GitHub names as the token's owner", async () => {
    const read = await readWith(() => ({ status: 200, body: OWNER_BODY }));

    expect(read).toEqual({
      ok: true,
      value: requireReviewerId(BigInt(OWNER_ID)),
    });
  });

  it("asks for the token's own user, sent on the token", async () => {
    const seen: string[] = [];
    await readWith((request) => {
      seen.push(
        `${request.method} ${request.path}`,
        request.authorization ?? "",
      );
      return { status: 200, body: OWNER_BODY };
    });

    expect(seen).toEqual(["GET /user", `token ${OPERATOR}`]);
  });

  it.each([
    { status: 401, code: "unauthorized" },
    { status: 403, code: "forbidden" },
    { status: 404, code: "not-found" },
  ])("reads a $status as a refusal of the token", async (refusal) => {
    const read = await readWith(() => ({
      status: refusal.status,
      body: { message: `refused ${OPERATOR}` },
    }));

    expect(read.ok).toBe(false);
    expect(read.ok ? undefined : read.error.code).toBe(refusal.code);
    expect(read.ok ? false : isTokenRefusal(read.error)).toBe(true);
    expect(JSON.stringify(read)).not.toContain(OPERATOR);
  });

  it.each<{ name: string; answer: StubResponse }>([
    {
      name: "a rate-limited 403",
      answer: {
        status: 403,
        body: { message: "API rate limit exceeded" },
        headers: { "x-ratelimit-remaining": "0" },
      },
    },
    { name: "an ill-shaped 200", answer: { status: 200, body: { id: "x" } } },
    { name: "a 502", answer: { status: 502, body: { message: "bad" } } },
  ])("reads $name as no verdict on the token", async ({ answer }) => {
    const read = await readWith(() => answer);

    expect(read.ok).toBe(false);
    expect(read.ok ? true : isTokenRefusal(read.error)).toBe(false);
  });
});
