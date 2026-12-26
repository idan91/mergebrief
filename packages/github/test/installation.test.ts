// Installation presence, read on the App's own JWT: a deleted installation
// cannot mint a token, so 404 is the answer "gone", never a failure.
import { describe, expect, it } from "vitest";
import { GitHubApiErrorCodes } from "../src/errors";
import {
  readInstallationPresence,
  verifyRepositoryInstallation,
} from "../src/operations/installation";
import { InstallationPresences } from "../src/operations/installation/types";
import {
  makeApp,
  requireInstallationId,
  stubGitHubFetch,
  type StubResponse,
} from "./client/helpers";

const INSTALLATION_ID = requireInstallationId(99n);
const PRESENCE_PATH = "/app/installations/99";
const SHORT_DEADLINE_MS = 50;
/** Room past the read's own budget, still short of the production deadline. */
const TEST_SLACK_MS = 2_000;

function answerPresence(answer: StubResponse) {
  return stubGitHubFetch(() => answer);
}

describe("readInstallationPresence", () => {
  it("reads present on a 200, asked with the App's JWT", async () => {
    const stub = answerPresence({
      status: 200,
      body: { id: 99, account: { login: "acme" } },
    });

    const result = await readInstallationPresence(
      makeApp(stub),
      INSTALLATION_ID,
    );

    expect(result).toEqual({ ok: true, value: InstallationPresences.PRESENT });
    expect(stub.requests).toEqual([
      expect.objectContaining({ method: "GET", path: PRESENCE_PATH }),
    ]);
    expect(stub.requests[0]?.authorization).toMatch(/^bearer /i);
  });

  it("answers a sanitized failure on a 403 without the upstream text", async () => {
    const stub = answerPresence({
      status: 403,
      body: { message: "ghs_PLANTED_INSTALLATION_TOKEN refused" },
    });

    const result = await readInstallationPresence(
      makeApp(stub),
      INSTALLATION_ID,
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: GitHubApiErrorCodes.FORBIDDEN,
        status: 403,
        message:
          "failed to read installation presence: GitHub API returned status 403",
      },
    });
  });

  it("asks GitHub once on a 5xx, with no retry", async () => {
    const stub = answerPresence({ status: 502, body: { message: "down" } });

    const result = await readInstallationPresence(
      makeApp(stub),
      INSTALLATION_ID,
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.REQUEST_FAILED, status: 502 },
    });
    expect(stub.requests).toHaveLength(1);
  });

  it(
    "answers request-failed, never gone, when GitHub misses the deadline",
    { timeout: SHORT_DEADLINE_MS + TEST_SLACK_MS },
    async () => {
      const stub = stubGitHubFetch(() => undefined);
      const started = Date.now();

      const result = await readInstallationPresence(
        makeApp(stub),
        INSTALLATION_ID,
        { deadlineMs: SHORT_DEADLINE_MS },
      );

      expect(result).toMatchObject({
        ok: false,
        error: { code: GitHubApiErrorCodes.REQUEST_FAILED },
      });
      expect(Date.now() - started).toBeLessThan(
        SHORT_DEADLINE_MS + TEST_SLACK_MS,
      );
    },
  );
});

describe("verifyRepositoryInstallation", () => {
  const repo = { owner: "acme", repo: "widgets" };
  it.each([
    [{ id: 99, suspended_at: null }, true],
    [{ id: 100, suspended_at: null }, false],
    [{ id: 99, suspended_at: "2026-03-21T11:00:00Z" }, false],
  ] as const)(
    "checks only the named repository for %j",
    async (body, expected) => {
      const stub = answerPresence({ status: 200, body });
      const result = await verifyRepositoryInstallation(
        makeApp(stub),
        repo,
        INSTALLATION_ID,
      );
      expect(result).toEqual({ ok: true, value: expected });
      expect(stub.requests).toEqual([
        expect.objectContaining({
          method: "GET",
          path: "/repos/acme/widgets/installation",
        }),
      ]);
    },
  );

  it.each([200, 403, 404, 502])(
    "fails closed on an invalid reply with status %i",
    async (status) => {
      const stub = answerPresence({ status, body: { id: 99 } });
      const result = await verifyRepositoryInstallation(
        makeApp(stub),
        repo,
        INSTALLATION_ID,
      );
      expect(result.ok).toBe(false);
      expect(stub.requests).toHaveLength(1);
    },
  );
});
