import type { Octokit } from "octokit";
import { describe, expect, it, vi } from "vitest";
import { GitHubApiErrorCodes } from "../src/errors";
import { readPendingReviewThreads } from "../src/operations/pending-review-threads";
import {
  graphqlResponseError,
  LEAKED_TOKEN,
  makeSecondaryLimitError,
} from "./fixtures/graphql-error";

const INPUT = { reviewNodeId: "PRR_1", threadIds: ["PRRT_1", "PRRT_2"] };

function makeThread(commentId: string, body: string) {
  return {
    path: "src/a.ts",
    subjectType: "LINE",
    diffSide: "RIGHT",
    originalLine: 12,
    startDiffSide: null,
    originalStartLine: null,
    comments: { nodes: [{ id: commentId, body }] },
  };
}

function makeComments(
  ...nodes: { readonly id: string; readonly fullDatabaseId: string }[]
) {
  const placed = nodes.map((node) => ({
    ...node,
    path: "src/a.ts",
    body: "x",
  }));
  return { comments: { totalCount: nodes.length, nodes: placed } };
}

const FIRST = { id: "PRRC_1", fullDatabaseId: "999" };
const SECOND = { id: "PRRC_2", fullDatabaseId: "1000" };

function readWith(graphql: ReturnType<typeof vi.fn>) {
  const octokit = { graphql } as unknown as Octokit;
  return readPendingReviewThreads(octokit, INPUT);
}

describe("readPendingReviewThreads", () => {
  it("answers the threads in the order their comments were made", async () => {
    const graphql = vi.fn().mockResolvedValue({
      node: makeComments(SECOND, FIRST),
      nodes: [makeThread("PRRC_2", "second"), makeThread("PRRC_1", "first")],
    });

    const result = await readWith(graphql);

    const where = { path: "src/a.ts", subjectType: "line", side: "RIGHT" };
    expect(result).toEqual({
      ok: true,
      value: {
        otherComments: [],
        threads: [
          { ...where, line: 12, body: "first" },
          { ...where, line: 12, body: "second" },
        ],
      },
    });
    expect(graphql).toHaveBeenCalledTimes(1);
    const [, variables] = graphql.mock.calls[0] ?? [];
    expect(variables).toEqual({
      id: "PRR_1",
      threadIds: ["PRRT_1", "PRRT_2"],
    });
  });

  it("tells the threads asked for from every other comment", async () => {
    const graphql = vi.fn().mockResolvedValue({
      node: makeComments(FIRST, SECOND),
      nodes: [makeThread("PRRC_1", "first"), makeThread("PRRC_9", "elsewhere")],
    });

    expect(await readWith(graphql)).toMatchObject({
      ok: true,
      value: {
        threads: [{ body: "first" }],
        otherComments: [{ path: "src/a.ts", body: "x" }],
      },
    });
  });

  it.each([
    { shape: "a missing review", answer: { node: null, nodes: [] } },
    {
      shape: "a node that is no thread",
      answer: { node: makeComments(), nodes: [{}] },
    },
    { shape: "an answer cut off", answer: undefined },
    {
      shape: "a list shorter than its own count",
      answer: { node: { comments: { totalCount: 1, nodes: [] } }, nodes: [] },
    },
  ])("fails on $shape", async ({ answer }) => {
    const graphql = vi.fn().mockResolvedValue(answer);

    expect(await readWith(graphql)).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.REQUEST_FAILED },
    });
  });

  it("passes on the wait a rate limit names", async () => {
    const graphql = vi.fn().mockRejectedValue(makeSecondaryLimitError(60));

    expect(await readWith(graphql)).toMatchObject({
      ok: false,
      error: {
        code: GitHubApiErrorCodes.RATE_LIMITED,
        retryAfterSeconds: 60,
      },
    });
  });

  it("maps a refusal without copying GitHub's message", async () => {
    const refusal = graphqlResponseError([
      { type: "FORBIDDEN", message: "no" },
    ]);
    const result = await readWith(vi.fn().mockRejectedValue(refusal));

    expect(result).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.FORBIDDEN },
    });
    expect(JSON.stringify(result)).not.toContain(LEAKED_TOKEN);
  });
});
