import { describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { BASE_SHA, HEAD_SHA, SPAN_FLAGS } from "./harness/consts";
import {
  expectRefusedBeforeRequest,
  expectRelayedRequest,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
} from "./harness/offline";
import { PULL_PATH } from "./harness/revisions";

const ROOT = `${PULL_PATH}/combined`;
const SPAN = `?base=${BASE_SHA}&head=${HEAD_SHA}`;
const MAX_ID = "9223372036854775807";

describe("combined", () => {
  it.each([
    ["show", [], ""],
    ["history", [], "/history"],
    ["evidence", ["--result", MAX_ID], `/${MAX_ID}/evidence`],
  ] as const)(
    "relays %s verbatim with only the named operation after repo lookup",
    async (command, flags, suffix) => {
      const route = {
        method: "GET",
        path: ROOT + suffix + SPAN,
        body: '{ "future": true, "state": "new" }',
      };
      const run = await runCliOffline(
        ["combined", command, "7", ...SPAN_FLAGS, ...flags, "--json"],
        { routes: [OFFLINE_REPOS_ROUTE, route] },
      );

      expect(run.code).toBe(ExitCodes.OK);
      expect(run.out).toBe(route.body);
      expect(run.err).toEqual([]);
      expectRelayedRequest(run, route, undefined);
    },
  );

  it.each([
    [["show", "7"], "--base"],
    [["history", "7", "--base", BASE_SHA], "--head"],
    [["show", "7", "--base", BASE_SHA, "--head", ""], "--head"],
    [["show", "0", ...SPAN_FLAGS], "PR number"],
    [["evidence", "7", ...SPAN_FLAGS], "--result"],
    [["evidence", "7", ...SPAN_FLAGS, "--result", "01"], "--result"],
    [["evidence", "7", ...SPAN_FLAGS, "--result", "2.5"], "--result"],
    [["evidence", "7", ...SPAN_FLAGS, "--result", "9".repeat(20)], "--result"],
  ] as const)(
    "refuses invalid arguments before transport in case %#",
    async (args, flag) => {
      const run = await runCliOffline(["combined", ...args]);
      expectRefusedBeforeRequest(run, flag);
    },
  );
});

function runDisplay(
  command: string,
  suffix: string,
  response: unknown,
  ...flags: string[]
) {
  const route = {
    method: "GET",
    path: ROOT + suffix + SPAN,
    body: JSON.stringify(response),
  };
  return runCliOffline(["combined", command, "7", ...SPAN_FLAGS, ...flags], {
    routes: [OFFLINE_REPOS_ROUTE, route],
  });
}

describe("Combined for people", () => {
  const answer = {
    lead: "Review\u001b[0m",
    outcomes: [
      {
        title: "Quota",
        explanation: "Reserves space",
        gaps: ["missing test"],
        table: [["Allowed", "100"]],
        first: {
          kind: "code",
          side: "old",
          path: "a\u202e.ts",
          startLine: 3,
          endLine: 3,
          lines: ["do\u200dit()"],
        },
        related: [],
      },
    ],
  };
  const result = { id: "12", baseSha: BASE_SHA, headSha: HEAD_SHA, answer };

  it("shows the result and gaps without terminal controls", async () => {
    const run = await runDisplay("show", "", {
      state: "current",
      canRequest: false,
      result,
    });
    expect(run.out).toContain("current · request unavailable");
    expect(run.out).toContain(`Result 12 · ${BASE_SHA}..${HEAD_SHA}`);
    expect(run.out).toContain("Review[U+001B][0m");
    expect(run.out).toContain("Quota");
    expect(run.out).toContain("Reserves space");
    expect(run.out).toContain("Allowed | 100");
    expect(run.out).toContain("Gap · missing test");
    expect(run.out).not.toContain("it()");
  });

  it("lists the original span in history and names an empty history", async () => {
    const history = await runDisplay("history", "/history", {
      results: [result],
    });
    expect(history.out).toContain(`Result 12 · ${BASE_SHA}..${HEAD_SHA}`);
    const empty = await runDisplay("history", "/history", { results: [] });
    expect(empty.out).toBe("No saved results\n");
  });

  it("shows the named evidence with its side, location and escaped source", async () => {
    const run = await runDisplay(
      "evidence",
      "/12/evidence",
      { resultId: "12", answer },
      "--result",
      "12",
    );
    expect(run.out).toContain("Result 12");
    expect(run.out).toContain("code · old · a[U+202E].ts:3-3");
    expect(run.out).toContain("do[U+200D]it()");
  });
});
