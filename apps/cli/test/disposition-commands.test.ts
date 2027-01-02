import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_SHA, HEAD_SHA, SPAN_FLAGS } from "./harness/consts";
import {
  expectRefusedBeforeRequest,
  expectRelayedRequest,
  HUMAN_ONLY_REFUSAL,
  OFFLINE_REPO_ID,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
} from "./harness/offline";
import {
  createOnlineCli,
  seedSessionedPr,
  type OnlineCli,
} from "./harness/online";

const ROOT_COMMENT_ID = 12345;
const THREAD_NODE_ID = "PRRT_thread1";
const SPAN_QUERY = `base=${BASE_SHA}&head=${HEAD_SHA}`;
const PULL_PATH = `/api/repos/${OFFLINE_REPO_ID}/pulls/7`;
const FLAG = {
  filePath: "src/a.ts",
  attribute: "sql-injection",
  regionStart: 10,
  regionEnd: 14,
};
const FLAGS_PAYLOAD = JSON.stringify({ flags: [FLAG] });
const ADDRESS_PAYLOAD = JSON.stringify({
  flags: [{ ...FLAG, evidence: { kind: "manual-note", ref: "by hand" } }],
});

function threadWalkPage(): unknown {
  return {
    repository: {
      pullRequest: {
        reviewThreads: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              id: THREAD_NODE_ID,
              isResolved: false,
              comments: {
                nodes: [{ fullDatabaseId: String(ROOT_COMMENT_ID) }],
              },
            },
          ],
        },
      },
    },
  };
}

/** Each GraphQL request gets the next answer in order. */
function stubGraphql(world: CliApiHarness, answers: readonly unknown[]): void {
  const pending = [...answers];
  world.github.serve((url) => {
    if (!url.endsWith("/graphql")) {
      return undefined;
    }
    const data = pending.shift();
    return data === undefined
      ? Response.json({ data: null, errors: [{ message: "boom" }] })
      : Response.json({ data });
  });
}

describe("disposition commands over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    world = await startCliApiHarness();
    cli = createOnlineCli(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("reclassify --category writes the override and prints nothing", async () => {
    await seedSessionedPr(world, {
      body: JSON.stringify({ changeGroups: [{ id: "grp-1" }], chunks: [] }),
    });
    await cli.login();
    const result = await cli.run([
      "reclassify",
      "7",
      "grp-1",
      "--category",
      "bugfix",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe("");

    const session = await cli.run(["session", "7", ...SPAN_FLAGS, "--json"]);
    expect(session.out).toContain(
      '"reclassifications":[{"changeGroupId":"grp-1","category":"bugfix"}]',
    );
  });

  it("thread resolve flips over GitHub with a verbatim receipt, no span", async () => {
    await seedSessionedPr(world);
    await cli.login();
    stubGraphql(world, [
      threadWalkPage(),
      { resolveReviewThread: { thread: { isResolved: true } } },
    ]);
    const result = await cli.run([
      "thread",
      "resolve",
      "7",
      String(ROOT_COMMENT_ID),
      "--json",
    ]);
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(JSON.parse(result.out)).toEqual({
      resolved: true,
      alreadyInTargetState: false,
    });
  });

  it("ready marks the PR ready with empty stdout and no span", async () => {
    await seedSessionedPr(world);
    await cli.login();
    for (const argv of [
      ["ready", "7", "--json"],
      ["ready", "7"],
    ]) {
      stubGraphql(world, [
        {
          repository: {
            pullRequest: {
              id: "PR_node1",
              isDraft: true,
              updatedAt: "2026-10-01T10:00:00Z",
            },
          },
        },
        {
          markPullRequestReadyForReview: {
            pullRequest: { isDraft: false, updatedAt: "2026-10-01T10:05:00Z" },
          },
        },
      ]);
      const result = await cli.run(argv);
      expect(result.err).toEqual([]);
      expect(result.code).toBe(ExitCodes.OK);
      expect(result.out).toBe("");
    }
  });
});

describe("risk refusals before any request", () => {
  it("risk dismiss without -F exits 2 with one line naming the requirement", async () => {
    const result = await runCliOffline([
      "risk",
      "dismiss",
      "7",
      "--reason",
      "false positive",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expectRefusedBeforeRequest(result, "-F");
  });

  it("risk dismiss --reason conflicts with a payload reason, exit 2", async () => {
    const result = await runCliOffline(
      ["risk", "dismiss", "7", "-F", "-", "--reason", "twice", ...SPAN_FLAGS],
      { stdin: JSON.stringify({ flags: [], reason: "already here" }) },
    );
    expectRefusedBeforeRequest(result, "--reason");
  });

  it("risk dismiss --reason on a non-object payload exits 2, nothing merged", async () => {
    const result = await runCliOffline(
      ["risk", "dismiss", "7", "-F", "-", "--reason", "nope", ...SPAN_FLAGS],
      { stdin: JSON.stringify([FLAG]) },
    );
    expectRefusedBeforeRequest(result, "JSON object");
  });
});

describe("disposition relays over a scripted api", () => {
  it.each([
    [
      ["risk", "dismiss", "7", "-F", "-", "--reason", "false positive"],
      FLAGS_PAYLOAD,
      JSON.stringify({ flags: [FLAG], reason: "false positive" }),
    ],
    [["risk", "address", "7", "-F", "-"], ADDRESS_PAYLOAD, ADDRESS_PAYLOAD],
    [["risk", "reopen", "7", "-F", "-"], FLAGS_PAYLOAD, FLAGS_PAYLOAD],
  ])(
    "%j relays the server's human-only refusal as exit 5",
    async (argv, stdin, sent) => {
      const route = {
        method: "POST",
        path: `${PULL_PATH}/session/risks/${argv[1]}?${SPAN_QUERY}`,
        status: 403,
        body: HUMAN_ONLY_REFUSAL,
      };
      const result = await runCliOffline([...argv, ...SPAN_FLAGS, "--json"], {
        stdin,
        routes: [OFFLINE_REPOS_ROUTE, route],
      });
      expect(result.code).toBe(ExitCodes.SERVER_REJECTED);
      expect(result.out).toBe("");
      expect(result.err).toHaveLength(1);
      expect(result.err[0]).toContain("403");
      expectRelayedRequest(result, route, sent);
    },
  );

  it("outcome sets the session intent; receipt verbatim", async () => {
    const receipt = JSON.stringify({ outcome: "request-changes" });
    const route = {
      method: "PUT",
      path: `${PULL_PATH}/session/outcome?${SPAN_QUERY}`,
      body: receipt,
    };
    const result = await runCliOffline(
      ["outcome", "7", "request-changes", ...SPAN_FLAGS, "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(receipt);
    expectRelayedRequest(result, route, receipt);
  });

  it("thread unresolve mirrors resolve", async () => {
    const receipt = JSON.stringify({
      resolved: false,
      alreadyInTargetState: false,
    });
    const route = {
      method: "POST",
      path: `${PULL_PATH}/comments/${ROOT_COMMENT_ID}/unresolve`,
      body: receipt,
    };
    const result = await runCliOffline(
      ["thread", "unresolve", "7", String(ROOT_COMMENT_ID), "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(receipt);
    expectRelayedRequest(result, route, undefined);
  });
});
