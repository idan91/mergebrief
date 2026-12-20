import { describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { BASE_SHA, HEAD_SHA, SPAN_FLAGS } from "./harness/consts";
import {
  expectRefusedBeforeRequest,
  expectRelayedRequest,
  OFFLINE_REPO_ID,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
} from "./harness/offline";

const PLANS = `/api/repos/${OFFLINE_REPO_ID}/pulls/7/session/plans`;
const SPAN = `?base=${BASE_SHA}&head=${HEAD_SHA}`;

const PLAN_ID = "e051cd60-f0ca-438d-b120-2bc5aa76f712";
const PLAN_PATH = `${PLANS}/${PLAN_ID}${SPAN}`;
const SET = ["plan", "set", "7"];
const CLEAR = ["plan", "clear", "7"];
const SET_PLAN = [...SET, PLAN_ID, ...SPAN_FLAGS];
const CLEAR_PLAN = [...CLEAR, PLAN_ID, ...SPAN_FLAGS];
const CHOICE = ["--choice", "revisit"];
const QUESTION = ["--question", "refresh"];
const VERSION = ["--expected-version", "1"];

describe("plan", () => {
  it("lists only the named span's private plans verbatim", async () => {
    const route = {
      method: "GET",
      path: PLANS + SPAN,
      body: '{ "plans": [], "future": true }',
    };
    const run = await runCliOffline(
      ["plan", "list", "7", ...SPAN_FLAGS, "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expect(run.err).toEqual([]);
    expectRelayedRequest(run, route, undefined);
  });

  it("creates a plan for one question without reading private work first", async () => {
    const route = {
      method: "PUT",
      path: PLAN_PATH,
      body: `{ "plan": { "id": "${PLAN_ID}", "version": 1 } }`,
    };
    const run = await runCliOffline(
      [
        ...SET_PLAN,
        ...CHOICE,
        ...QUESTION,
        "--wording",
        "Check after the fix",
        "--json",
      ],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expectRelayedRequest(
      run,
      route,
      JSON.stringify({
        choice: "revisit",
        wording: "Check after the fix",
        target: { kind: "question", id: "refresh" },
      }),
    );
  });

  it("creates a plan for the exact saved outcome without losing ID precision", async () => {
    const route = {
      method: "PUT",
      path: PLAN_PATH,
      body: '{"plan":{"version":1}}',
    };
    const run = await runCliOffline(
      [...SET_PLAN, ...CHOICE, "--outcome", "9007199254740993:2", "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expectRelayedRequest(
      run,
      route,
      '{"choice":"revisit","target":{"kind":"outcome","id":"9007199254740993:2"}}',
    );
  });

  it("updates only the selected version without sending a new target", async () => {
    const route = {
      method: "PUT",
      path: PLAN_PATH,
      body: '{"plan":{"version":3}}',
    };
    const run = await runCliOffline(
      [...SET_PLAN, "--choice", "enough-for-now", "--expected-version", "2"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(`${route.body}\n`);
    expectRelayedRequest(
      run,
      route,
      '{"choice":"enough-for-now","expectedVersion":2}',
    );
  });

  it("clears just one plan with the expected version in the DELETE body", async () => {
    const route = {
      method: "DELETE",
      path: PLAN_PATH,
      body: '{ "version": 4 }',
    };
    const run = await runCliOffline(
      [...CLEAR_PLAN, "--expected-version", "3", "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expectRelayedRequest(run, route, '{"expectedVersion":3}');
  });

  const create = [...SET_PLAN, ...CHOICE];
  it.each([
    [["plan", "list", "7"], "--base"],
    [["plan", "list", "7", "--base", BASE_SHA], "--head"],
    [["plan", "list", "7", "--base", "", "--head", HEAD_SHA], "--base"],
    [[...SET, PLAN_ID, ...CHOICE, ...QUESTION], "--base"],
    [[...CLEAR, PLAN_ID, ...VERSION], "--base"],
    [[...CLEAR, "bad-id", ...SPAN_FLAGS, ...VERSION], "UUID"],
    [[...SET, "bad-id", ...SPAN_FLAGS, ...CHOICE, ...QUESTION], "UUID"],
    [[...SET_PLAN, "--question", "refresh"], "--choice"],
    [[...SET_PLAN, "--choice", "approve", "--question", "refresh"], "--choice"],
    [create, "--question"],
    [[...create, "--outcome", "2:1", "--outcome", "2:2"], "--outcome"],
    [[...create, "--outcome", "2:1", ...QUESTION], "--outcome"],
    [[...create, "--outcome", "2:1", ...VERSION], "--outcome"],
    [[...create, "--outcome", "0:1"], "--outcome"],
    [[...create, "--outcome", "2:01"], "--outcome"],
    [[...create, "--outcome", "2:0"], "--outcome"],
    [[...create, "--outcome", "2:3:4"], "--outcome"],
    [[...create, "--outcome", "2"], "--outcome"],
    [[...create, "--outcome", "9223372036854775808:1"], "--outcome"],
    [[...create, ...QUESTION, ...VERSION], "--question"],
    [[...create, "--question", ""], "--question"],
    [[...create, "--question", "q".repeat(257)], "--question"],
    [[...create, ...QUESTION, "--wording", "w".repeat(2001)], "--wording"],
    [[...create, "--expected-version", "0"], "--expected-version"],
    [CLEAR_PLAN, "--expected-version"],
    [[...CLEAR_PLAN, "--expected-version", "1.5"], "--expected-version"],
    [
      [...CLEAR_PLAN, "--expected-version", "9007199254740993"],
      "--expected-version",
    ],
  ] as const)(
    "refuses invalid plan arguments before any request in case %#",
    async (args, flag) => {
      const run = await runCliOffline(args);
      expectRefusedBeforeRequest(run, flag);
    },
  );

  it("reports a stale version once without fetching or retrying", async () => {
    const route = {
      method: "DELETE",
      path: PLAN_PATH,
      status: 409,
      body: '{"error":"Plan changed"}',
    };
    const run = await runCliOffline(
      [...CLEAR_PLAN, "--expected-version", "1"],
      {
        routes: [OFFLINE_REPOS_ROUTE, route],
      },
    );

    expect(run.code).toBe(ExitCodes.SERVER_REJECTED);
    expect(run.out).toBe("");
    expect(run.err).toEqual(["Plan changed (HTTP 409)"]);
    expectRelayedRequest(run, route, '{"expectedVersion":1}');
  });
});
