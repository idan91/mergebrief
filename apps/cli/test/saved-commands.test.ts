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

const SAVED_ITEMS = `/api/repos/${OFFLINE_REPO_ID}/pulls/7/session/saved-items`;
const SPAN = `?base=${BASE_SHA}&head=${HEAD_SHA}`;

const SAVED_ID = "e051cd60-f0ca-438d-b120-2bc5aa76f712";
const SAVED_PATH = `${SAVED_ITEMS}/${SAVED_ID}${SPAN}`;
const SET = ["saved", "set", "7"];
const CLEAR = ["saved", "clear", "7"];
const SET_SAVED = [...SET, SAVED_ID, ...SPAN_FLAGS];
const CLEAR_SAVED = [...CLEAR, SAVED_ID, ...SPAN_FLAGS];
const GROUP = ["--group", "refresh"];
const VERSION = ["--expected-version", "1"];

describe("saved", () => {
  it("lists only the named span's saved changes verbatim", async () => {
    const route = {
      method: "GET",
      path: SAVED_ITEMS + SPAN,
      body: '{ "items": [], "future": true }',
    };
    const run = await runCliOffline(
      ["saved", "list", "7", ...SPAN_FLAGS, "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expect(run.err).toEqual([]);
    expectRelayedRequest(run, route, undefined);
  });

  it("saves one change group without reading private work first", async () => {
    const route = {
      method: "PUT",
      path: SAVED_PATH,
      body: `{ "item": { "id": "${SAVED_ID}", "version": 1 } }`,
    };
    const run = await runCliOffline(
      [...SET_SAVED, ...GROUP, "--note", "Check after the fix", "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expectRelayedRequest(
      run,
      route,
      JSON.stringify({
        wording: "Check after the fix",
        target: { kind: "question", id: "refresh" },
      }),
    );
  });

  it("saves the exact outcome without losing ID precision", async () => {
    const route = {
      method: "PUT",
      path: SAVED_PATH,
      body: '{"item":{"version":1}}',
    };
    const run = await runCliOffline(
      [...SET_SAVED, "--outcome", "9007199254740993:2", "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expectRelayedRequest(
      run,
      route,
      '{"target":{"kind":"outcome","id":"9007199254740993:2"}}',
    );
  });

  it("updates only the selected version without sending a new target", async () => {
    const route = {
      method: "PUT",
      path: SAVED_PATH,
      body: '{"item":{"version":3}}',
    };
    const run = await runCliOffline([...SET_SAVED, "--expected-version", "2"], {
      routes: [OFFLINE_REPOS_ROUTE, route],
    });

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(`${route.body}\n`);
    expectRelayedRequest(run, route, '{"expectedVersion":2}');
  });

  it("clears one saved change with its version in the DELETE body", async () => {
    const route = {
      method: "DELETE",
      path: SAVED_PATH,
      body: '{ "version": 4 }',
    };
    const run = await runCliOffline(
      [...CLEAR_SAVED, "--expected-version", "3", "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, route] },
    );

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(route.body);
    expectRelayedRequest(run, route, '{"expectedVersion":3}');
  });

  it.each([
    [["saved", "list", "7"], "--base"],
    [["saved", "list", "7", "--base", BASE_SHA], "--head"],
    [["saved", "list", "7", "--base", "", "--head", HEAD_SHA], "--base"],
    [[...SET, SAVED_ID, ...GROUP], "--base"],
    [[...CLEAR, SAVED_ID, ...VERSION], "--base"],
    [[...CLEAR, "bad-id", ...SPAN_FLAGS, ...VERSION], "UUID"],
    [[...SET, "bad-id", ...SPAN_FLAGS, ...GROUP], "UUID"],
    [[...SET_SAVED, ...GROUP, "--choice", "revisit"], "--choice"],
    [[...SET_SAVED, ...GROUP, "--note", " "], "--note"],
    [SET_SAVED, "--group"],
    [[...SET_SAVED, "--outcome", "2:1", "--outcome", "2:2"], "--outcome"],
    [[...SET_SAVED, "--outcome", "2:1", ...GROUP], "--outcome"],
    [[...SET_SAVED, "--outcome", "2:1", ...VERSION], "--outcome"],
    [[...SET_SAVED, "--outcome", "0:1"], "--outcome"],
    [[...SET_SAVED, "--outcome", "2:01"], "--outcome"],
    [[...SET_SAVED, "--outcome", "2:0"], "--outcome"],
    [[...SET_SAVED, "--outcome", "2:3:4"], "--outcome"],
    [[...SET_SAVED, "--outcome", "2"], "--outcome"],
    [[...SET_SAVED, "--outcome", "9223372036854775808:1"], "--outcome"],
    [[...SET_SAVED, ...GROUP, ...VERSION], "--group"],
    [[...SET_SAVED, "--group", ""], "--group"],
    [[...SET_SAVED, "--group", "q".repeat(257)], "--group"],
    [[...SET_SAVED, ...GROUP, "--note", "w".repeat(2001)], "--note"],
    [[...SET_SAVED, "--expected-version", "0"], "--expected-version"],
    [CLEAR_SAVED, "--expected-version"],
    [[...CLEAR_SAVED, "--expected-version", "1.5"], "--expected-version"],
    [
      [...CLEAR_SAVED, "--expected-version", "9007199254740993"],
      "--expected-version",
    ],
  ] as const)(
    "refuses invalid arguments before any request in case %#",
    async (args, flag) => {
      const run = await runCliOffline(args);
      expectRefusedBeforeRequest(run, flag);
    },
  );

  it("reports a stale version once without fetching or retrying", async () => {
    const route = {
      method: "DELETE",
      path: SAVED_PATH,
      status: 409,
      body: '{"error":"Saved item changed"}',
    };
    const run = await runCliOffline(
      [...CLEAR_SAVED, "--expected-version", "1"],
      {
        routes: [OFFLINE_REPOS_ROUTE, route],
      },
    );

    expect(run.code).toBe(ExitCodes.SERVER_REJECTED);
    expect(run.out).toBe("");
    expect(run.err).toEqual(["Saved item changed (HTTP 409)"]);
    expectRelayedRequest(run, route, '{"expectedVersion":1}');
  });
});
