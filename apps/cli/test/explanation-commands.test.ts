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

const ROOT = `${PULL_PATH}/explanation`;
const SPAN = `?base=${BASE_SHA}&head=${HEAD_SHA}`;
const QUOTE = "ac".repeat(32);
const MAX_ID = "9223372036854775807";

describe("explanation", () => {
  it.each([
    ["show", [], ""],
    ["history", [], "/history"],
    ["evidence", ["--result", MAX_ID], `/${MAX_ID}/evidence`],
    ["estimate", [], "/estimate"],
    ["status", ["--attempt", "42"], "/requests/42"],
    ["request", ["--quote", QUOTE], "/requests"],
  ] as const)(
    "relays %s verbatim with only the named operation after repo lookup",
    async (command, flags, suffix) => {
      const write = command === "request";
      const route = {
        method: write ? "POST" : "GET",
        path: ROOT + suffix + SPAN,
        body: '{ "future": true, "state": "new" }',
      };
      const run = await runCliOffline(
        ["explanation", command, "7", ...SPAN_FLAGS, ...flags, "--json"],
        { routes: [OFFLINE_REPOS_ROUTE, route] },
      );

      expect(run.code).toBe(ExitCodes.OK);
      expect(run.out).toBe(route.body);
      expect(run.err).toEqual([]);
      expectRelayedRequest(
        run,
        route,
        write ? `{"quoteId":"${QUOTE}"}` : undefined,
      );
    },
  );

  it.each([
    [["show", "7"], "--base"],
    [["history", "7", "--base", BASE_SHA], "--head"],
    [["estimate", "7", "--base", " ", "--head", HEAD_SHA], "--base"],
    [["show", "7", "--base", BASE_SHA, "--head", ""], "--head"],
    [["show", "0", ...SPAN_FLAGS], "PR number"],
    [["estimate", "2147483648", ...SPAN_FLAGS], "PR number"],
    [["status", "7", ...SPAN_FLAGS], "--attempt"],
    [["status", "7", ...SPAN_FLAGS, "--attempt", "0"], "--attempt"],
    [
      ["status", "7", ...SPAN_FLAGS, "--attempt", "9223372036854775808"],
      "--attempt",
    ],
    [["evidence", "7", ...SPAN_FLAGS], "--result"],
    [["evidence", "7", ...SPAN_FLAGS, "--result", "01"], "--result"],
    [["evidence", "7", ...SPAN_FLAGS, "--result", "2.5"], "--result"],
    [["evidence", "7", ...SPAN_FLAGS, "--result", "9".repeat(20)], "--result"],
    [["request", "7", ...SPAN_FLAGS], "--quote"],
    [
      ["request", "7", ...SPAN_FLAGS, "--quote", QUOTE.toUpperCase()],
      "--quote",
    ],
    [["request", "7", ...SPAN_FLAGS, "--quote", QUOTE.slice(1)], "--quote"],
    [["request", "7", ...SPAN_FLAGS, "--quote", "g".repeat(64)], "--quote"],
  ] as const)(
    "refuses invalid arguments before transport in case %#",
    async (args, flag) => {
      const run = await runCliOffline(["explanation", ...args]);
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
    method: command === "request" ? "POST" : "GET",
    path: ROOT + suffix + SPAN,
    body: JSON.stringify(response),
  };
  return runCliOffline(["explanation", command, "7", ...SPAN_FLAGS, ...flags], {
    routes: [OFFLINE_REPOS_ROUTE, route],
  });
}

describe("Explanation for people", () => {
  it("reports unavailable estimates and shows available limits", async () => {
    const unavailable = await runDisplay("estimate", "/estimate", {
      available: false,
      reason: "disabled",
    });
    expect(unavailable.out).toBe("Estimate unavailable · disabled\n");
    const quote = await runDisplay("estimate", "/estimate", {
      available: true,
      quoteId: QUOTE,
      expiresAt: "2026-12-20T14:00:00Z",
      inputTokens: 89,
      maxOutputTokens: 400,
    });
    expect(quote.out).toContain(
      `Quote ${QUOTE} · expires 2026-12-20T14:00:00Z`,
    );
    expect(quote.out).toContain("89 input tokens · 400 max output tokens");
  });

  it("identifies the recipient and subscription limits before confirmation", async () => {
    const quote = await runDisplay("estimate", "/estimate", {
      available: true,
      quoteId: QUOTE,
      inputTokens: 765,
      maxOutputTokens: 900,
      route: {
        provider: "claude-code",
        model: "claude-opus-5-5",
        effort: "high",
      },
    });
    expect(quote.out).toContain("claude-code / claude-opus-5-5 / high");
    expect(quote.out).toContain("internal retries");
    expect(quote.out).not.toContain("max output");
  });

  it("says how many calls an explanation in parts takes", async () => {
    const quote = await runDisplay("estimate", "/estimate", {
      available: true,
      quoteId: QUOTE,
      inputTokens: 1_200_000,
      maxOutputTokens: 900,
      calls: 4,
      route: { provider: "codex", model: "default", effort: "high" },
    });
    expect(quote.out).toContain("1200000 input tokens before the last call");
    expect(quote.out).toContain("900 output tokens reserved for each call");
    expect(quote.out).toContain("4 model calls, each one run of the daily cap");
    expect(quote.out).toContain("4 local CLI launches.");
  });

  it("gives the output limit of each call to a provider", async () => {
    const quote = await runDisplay("estimate", "/estimate", {
      available: true,
      quoteId: QUOTE,
      maxOutputTokens: 900,
      calls: 4,
      route: { provider: "openai", model: "gpt-6.3-astra", effort: "high" },
    });
    expect(quote.out).toContain("900 max output tokens for each call");
  });

  it("reports the attempt, elapsed time and safe reason without polling", async () => {
    const requested = await runDisplay(
      "request",
      "/requests",
      { id: "42", state: "joined" },
      "--quote",
      QUOTE,
    );
    expect(requested.out).toBe("Attempt 42 · joined\n");
    const status = await runDisplay(
      "status",
      "/requests/42",
      {
        id: "42",
        state: "uncertain",
        elapsedMs: 0,
        reason: "late\n\u001b[2J",
      },
      "--attempt",
      "42",
    );
    expect(status.out).toBe(
      "Attempt 42 · uncertain · 0 ms elapsed · late[U+000A][U+001B][2J\n" +
        "The provider may have charged this run. Another request starts a new one.\n",
    );
    expect(status.requests).toHaveLength(2);
  });

  const answer = {
    headline: "Review\u001b[0m",
    summary: "Space ran out before.",
    area: "Uploads: where files\u001b wait",
    why: "People lost files.",
    type: "bug-fix",
    check: { text: "A full disk refuses." },
    terms: [{ term: "Quota", meaning: "The space\u001b a team has." }],
    smaller: [
      {
        title: "Shorter wait",
        text: "Two seconds",
        passage: {
          kind: "code",
          side: "new",
          path: "wait.ts",
          startLine: 1,
          endLine: 1,
          lines: ["wait(2)"],
        },
      },
    ],
    omitted: 1,
    shortened: ["meta/snap\u202eshot.json"],
    outcomes: [
      {
        title: "Quota",
        explanation: "Reserves space",
        how: "It counts the bytes first.",
        gaps: ["missing test"],
        visual: {
          kind: "table",
          caption: "One request",
          columns: ["Allowed", "Used"],
          rows: [["100", "4\u202e2"]],
        },
        first: {
          label: "Quota check",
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
    expect(run.out).toContain(
      "Space ran out before.\nType · Bug fix\nArea · Uploads: where files[U+001B] wait\nWhy · People lost files.\nCheck first · A full disk refuses.\nTerm · Quota: The space[U+001B] a team has.\n",
    );
    expect(run.out).toContain(
      "Reserves space\nHow it works · It counts the bytes first.\n",
    );
    expect(run.out).toContain(
      "One request\n  Allowed | Used\n  100 | 4[U+202E]2\n",
    );
    expect(run.out).toContain(
      "Smaller change · Shorter wait: Two seconds\nChanges left out, no verified code · 1\nGenerated file, contents not read · meta/snap[U+202E]shot.json",
    );
    expect(run.out).toContain("Gap · missing test");
    expect(run.out).not.toContain("it()");
  });

  it("groups the changes of a large pull request by section", async () => {
    const sections = [
      { title: "Limits", text: "Space is counted." },
      { title: "Waits", text: "Answers come sooner." },
    ];
    const split = {
      ...answer,
      sections,
      outcomes: [{ ...answer.outcomes[0], visual: undefined, section: 1 }],
      smaller: [{ ...answer.smaller[0], section: 2 }],
      unexplained: ["Move the\u001b queue"],
    };
    const run = await runDisplay("show", "", {
      state: "current",
      canRequest: false,
      result: { ...result, answer: split },
    });
    const lines = run.out.split("\n");
    const order = [
      "Section · Limits: Space is counted.",
      "Reserves space",
      "Section · Waits: Answers come sooner.",
      "Smaller change · Shorter wait: Two seconds",
      "Change group not explained · Move the[U+001B] queue",
    ].map((line) => lines.findIndex((text) => text.includes(line)));
    expect(order).not.toContain(-1);
    const inOrder = order.toSorted((left, right) => left - right);
    expect(order).toEqual(inOrder);
  });

  const row = { label: "Upload", result: "Refused" };
  it.each([
    [
      "a comparison",
      {
        kind: "comparison",
        before: [{ text: "One limit" }, { text: "Files", change: "removed" }],
        after: [
          { text: "Files", change: "changed" },
          { text: "Pages", change: "added" },
        ],
      },
      "Limits\n  Before\n    One limit\n  - Files\n  After\n  ~ Files\n  + Pages\n",
    ],
    [
      "cases",
      {
        kind: "cases",
        rows: [
          { label: "Read", before: "Allowed", after: "Allowed" },
          { label: "Upload", before: "Allowed", after: "Refused" },
        ],
      },
      "Limits\n    Read · Allowed\n  ~ Upload · Allowed → Refused\n",
    ],
    [
      "results",
      { kind: "results", rows: [row, { ...row, label: "Read" }] },
      "Limits\n  Upload → Refused\n  Read → Refused\n",
    ],
    [
      "steps",
      {
        kind: "steps",
        steps: [{ label: "Count", detail: "All files" }, { label: "Save" }],
      },
      "Limits\n  1. Count · All files\n  2. Save\n",
    ],
    [
      "pictures",
      { kind: "pictures", before: "asset:old", after: "asset:new" },
      "Limits\n  Before · asset:old\n  After · asset:new\n",
    ],
    [
      "nothing for a newer kind",
      { kind: "map" },
      "counts the bytes first.\nGap",
    ],
  ])("prints %s", async (_reason, visual, expected) => {
    const outcomes = [
      { ...answer.outcomes[0], visual: { caption: "Limits", ...visual } },
    ];
    const run = await runDisplay("show", "", {
      state: "current",
      canRequest: false,
      result: { ...result, answer: { ...answer, outcomes } },
    });
    expect(run.out).toContain(expected);
  });

  it.each([
    [
      "the flow with its marks and branch",
      {
        caption: "One upload",
        paths: [
          {
            name: "In this PR",
            steps: [
              {
                label: "Count",
                detail: "All\u001b files",
                change: "changed",
                branch: {
                  when: "Over the limit",
                  steps: [{ label: "Refuse", change: "added" }],
                },
              },
              { label: "Save", change: "moved" },
            ],
          },
        ],
      },
      "a team has.\nOne upload\n  [In this PR]\n  ~ 1. Count · All[U+001B] files\n       Over the limit:\n         + 1. Refuse\n    2. Save\nQuota",
    ],
    [
      "no flow for a newer shape",
      { caption: "One upload", nodes: [] },
      "a team has.\nQuota",
    ],
  ])("prints %s", async (_reason, flow, expected) => {
    const run = await runDisplay("show", "", {
      state: "current",
      canRequest: false,
      result: { ...result, answer: { ...answer, flow } },
    });
    expect(run.out).toContain(expected);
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
    expect(run.out).toContain("Quota check · code · old · a[U+202E].ts:3-3");
    expect(run.out).toContain("do[U+200D]it()");
    expect(run.out).toContain(
      "Smaller change · Shorter wait: Two seconds\ncode · new · wait.ts:1-1\n  wait(2)\n",
    );
  });
});
