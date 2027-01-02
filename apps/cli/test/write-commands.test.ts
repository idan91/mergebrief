import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_SHA, HEAD_SHA, SPAN_FLAGS } from "./harness/consts";
import { STUB_REPO_ID } from "./harness/github-stub";
import {
  expectRefusedBeforeRequest,
  expectRelayedRequest,
  OFFLINE_REPO_ID,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
} from "./harness/offline";
import {
  createOnlineCli,
  seedSessionedPr,
  type OnlineCli,
} from "./harness/online";

const PULL_PATH = `/api/repos/${OFFLINE_REPO_ID}/pulls/7`;
const SUBMIT_PATH = `${PULL_PATH}/review/confirm?base=${BASE_SHA}&head=${HEAD_SHA}`;
const REPLY_PATH = `${PULL_PATH}/comments/12345/replies`;
const SUBMIT_RECEIPT = JSON.stringify({
  reviewId: 987001,
  commentsDegraded: false,
  commentsFolded: 0,
  commentsTotal: 0,
});

describe("write commands over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    world = await startCliApiHarness();
    cli = createOnlineCli(world);
    world.github.serve((url) => {
      if (/\/repos\/[^/]+\/[^/]+\/pulls\/\d+$/.test(url)) {
        return Response.json({
          base: {
            sha: BASE_SHA,
            repo: { id: STUB_REPO_ID, full_name: "octo/hello", private: true },
          },
          head: { sha: HEAD_SHA, ref: "branch", repo: null },
          state: "open",
          labels: [],
          user: { login: "author" },
          closed_at: null,
        });
      }
      if (/\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/reviews$/.test(url)) {
        return Response.json({ id: 987001, node_id: "PRR_stub" });
      }
      if (url.endsWith("/graphql")) {
        return Response.json({
          data: {
            submitPullRequestReview: { pullRequestReview: { id: "PRR_stub" } },
          },
        });
      }
      if (/\/comments\/\d+\/replies$/.test(url)) {
        return Response.json({ id: 987002 }, { status: 201 });
      }
      return undefined;
    });
  });

  afterEach(async () => {
    await world.close();
  });

  it("submit -F reads stdin and passes the receipt through verbatim", async () => {
    await seedSessionedPr(world);
    await cli.login();
    const payload = JSON.stringify({ outcome: "comment", body: "looks fine" });
    const preview = await cli.run(
      ["submit", "7", "--preview", "-F", "-", ...SPAN_FLAGS, "--json"],
      { readStdin: async () => payload },
    );
    expect(preview.code).toBe(ExitCodes.OK);
    const { previewId, body } = JSON.parse(preview.out);
    expect(body).toContain("Submitted with MergeBrief");
    const result = await cli.run([
      "submit",
      "7",
      "--confirm",
      previewId,
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(JSON.parse(result.out)).toEqual({
      reviewId: 987001,
      commentsDegraded: false,
      commentsFolded: 0,
      commentsTotal: 0,
    });
  });

  it("reply --body posts under the comment; receipt is verbatim", async () => {
    await seedSessionedPr(world);
    await cli.login();
    const result = await cli.run([
      "reply",
      "12345",
      "--pr",
      "7",
      "--body",
      "thanks, fixed",
      "--json",
    ]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(JSON.parse(result.out)).toEqual({ commentId: 987002 });
    expect(world.github.requested).toContain(
      "/repos/octo/hello/pulls/7/comments/12345/replies",
    );
  });
});

describe("write relays over a scripted api", () => {
  const submit = { method: "POST", path: SUBMIT_PATH, body: SUBMIT_RECEIPT };

  it("generate <number> presses Generate on the PR's current head", async () => {
    const regenerate = {
      method: "POST",
      path: `${PULL_PATH}/regenerate`,
      status: 202,
    };
    const result = await runCliOffline(["generate", "7"], {
      routes: [OFFLINE_REPOS_ROUTE, regenerate],
    });
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe("");
    expectRelayedRequest(result, regenerate, undefined);
  });

  const preview = {
    method: "POST",
    path: `${PULL_PATH}/review/preview?base=${BASE_SHA}&head=${HEAD_SHA}`,
    body: '{"previewId":"private","body":"exact preview"}',
  };
  it.each([
    [],
    ["--preview", "--confirm", "id"],
    ["--confirm", "id", "--body", "x"],
    ["--confirm", "id", "--include-receipt"],
    ["--confirm", "id", "-F", "-"],
    ["--confirm", "  "],
    ["--confirm", "953c672a"],
    ["--preview", "-F", "-", "--include-receipt"],
    ["--preview", "-F", "-", "--body", "extra"],
  ])("refuses conflicting or missing submit mode %j", async (...flags) => {
    const result = await runCliOffline(
      ["submit", "7", ...flags, ...SPAN_FLAGS],
      {
        stdin: '{"outcome":"approve"}',
      },
    );
    expect(result.code).toBe(ExitCodes.USAGE);
    expect(result.requests).toEqual([]);
  });

  it.each([
    '{"previewId":"not-a-preview-request"}',
    '{"outcome":"approve","includeReceipt":"true"}',
    '{"outcome":"comment","comments":[]}',
  ])("rejects invalid preview JSON before transport %s", async (stdin) => {
    const result = await runCliOffline(
      ["submit", "7", "--preview", "-F", "-", ...SPAN_FLAGS],
      { stdin },
    );
    expectRefusedBeforeRequest(result, "preview payload");
  });

  it("checks one uncertain attempt without sending another review", async () => {
    const id = "953c672a-8db2-477e-aaa8-defbc1b5db82";
    const status = {
      method: "GET",
      path: `${PULL_PATH}/review/attempts/${id}?base=${BASE_SHA}&head=${HEAD_SHA}`,
      body: '{"confirmed":false,"deliveryUncertain":true,"requiresNewPreview":false}',
    };
    const result = await runCliOffline(
      ["reviews", "7", "--attempt", id, ...SPAN_FLAGS, "--json"],
      {
        routes: [OFFLINE_REPOS_ROUTE, status],
      },
    );
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(status.body);
    expectRelayedRequest(result, status, undefined);
  });

  it("reads shared reviews for a named revision verbatim", async () => {
    const history = {
      method: "GET",
      path: `${PULL_PATH}/reviews/shared?base=${BASE_SHA}&head=${HEAD_SHA}`,
      body: '{"reviews":[{"reviewId":19,"body":"published"}]}',
    };
    const result = await runCliOffline(
      ["reviews", "7", ...SPAN_FLAGS, "--json"],
      {
        routes: [OFFLINE_REPOS_ROUTE, history],
      },
    );
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(history.body);
    expectRelayedRequest(result, history, undefined);
  });
  it("previews reviewer words with counts only by explicit choice", async () => {
    const result = await runCliOffline(
      [
        "submit",
        "7",
        "--preview",
        "--include-receipt",
        "--body",
        "ok",
        ...SPAN_FLAGS,
        "--json",
      ],
      { routes: [OFFLINE_REPOS_ROUTE, preview] },
    );
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(preview.body);
    expectRelayedRequest(
      result,
      preview,
      '{"outcome":"comment","body":"ok","includeReceipt":true}',
    );
  });

  it("submit -F <file> reads the payload from disk", async () => {
    const payload = JSON.stringify({ outcome: "comment", body: "ok" });
    const result = await runCliOffline(
      [
        "submit",
        "7",
        "--preview",
        "-F",
        "/payloads/review.json",
        ...SPAN_FLAGS,
        "--json",
      ],
      {
        routes: [OFFLINE_REPOS_ROUTE, preview],
        files: { "/payloads/review.json": payload },
      },
    );
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(preview.body);
    expectRelayedRequest(result, preview, payload);
  });

  const LOST_ID = "953c672a-8db2-477e-aaa8-defbc1b5db82";
  const PREVIEW_ARGS = [
    "submit",
    "7",
    "--preview",
    "--body",
    "ok",
    ...SPAN_FLAGS,
  ];
  const CONFIRM_ARGS = ["submit", "7", "--confirm", LOST_ID, ...SPAN_FLAGS];
  const PLAIN = '{"outcome":"comment","body":"ok"}';
  const NAMES_LOST = JSON.stringify({
    outcome: "comment",
    body: "ok",
    unconfirmedPreviewId: LOST_ID,
  });

  it("says a lost review got through before it previews another", async () => {
    const routes = [OFFLINE_REPOS_ROUTE, preview];
    const lost = await runCliOffline(CONFIRM_ARGS, { routes });
    expect(lost.code).toBe(ExitCodes.GENERIC);
    const { cacheDir } = lost;

    const delivered = {
      ...preview,
      status: 409,
      body: '{"error":"delivered","code":"review-already-delivered"}',
    };
    const warned = await runCliOffline(PREVIEW_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE, delivered],
      cacheDir,
    });
    expect(warned.code).toBe(ExitCodes.SERVER_REJECTED);
    expect(warned.err[0]).toContain("did reach github");
    expect(warned.requests.at(-1)?.body).toBe(NAMES_LOST);

    const next = await runCliOffline(PREVIEW_ARGS, { routes, cacheDir });
    expect(next.code).toBe(ExitCodes.OK);
    expect(next.requests.at(-1)?.body).toBe(PLAIN);
  });

  it("keeps naming a lost review until a preview settles it", async () => {
    const down = { ...preview, status: 502, body: "{}" };
    const { cacheDir } = await runCliOffline(CONFIRM_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE],
    });
    await runCliOffline(CONFIRM_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE, { ...submit, status: 429, body: "{}" }],
      cacheDir,
    });
    await runCliOffline(PREVIEW_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE, down],
      cacheDir,
    });
    const routes = [OFFLINE_REPOS_ROUTE, preview];
    const named = await runCliOffline(PREVIEW_ARGS, { routes, cacheDir });
    expect(named.requests.at(-1)?.body).toBe(NAMES_LOST);
    const next = await runCliOffline(PREVIEW_ARGS, { routes, cacheDir });
    expect(next.requests.at(-1)?.body).toBe(PLAIN);
  });

  it("keeps a lost review when another preview is refused", async () => {
    const { cacheDir } = await runCliOffline(CONFIRM_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE],
    });
    const other = LOST_ID.replace("953c", "853c");
    await runCliOffline(["submit", "7", "--confirm", other, ...SPAN_FLAGS], {
      routes: [OFFLINE_REPOS_ROUTE, { ...submit, status: 409, body: "{}" }],
      cacheDir,
    });
    const next = await runCliOffline(PREVIEW_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE, preview],
      cacheDir,
    });
    expect(next.requests.at(-1)?.body).toBe(NAMES_LOST);
  });

  it.each([
    ["confirmed", submit],
    ["refused", { ...submit, status: 409, body: "{}" }],
  ])("names no earlier review once GitHub's answer is %s", async (_n, sent) => {
    const { cacheDir } = await runCliOffline(CONFIRM_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE, sent],
    });
    const next = await runCliOffline(PREVIEW_ARGS, {
      routes: [OFFLINE_REPOS_ROUTE, preview],
      cacheDir,
    });
    expect(next.requests.at(-1)?.body).toBe(PLAIN);
  });

  it("submit warns on stderr how many of the comments were folded", async () => {
    const receipt = JSON.stringify({
      reviewId: 987001,
      commentsDegraded: true,
      commentsFolded: 1,
      commentsTotal: 3,
    });
    const foldedSubmit = { ...submit, body: receipt };
    const result = await runCliOffline(
      ["submit", "7", "--confirm", LOST_ID, ...SPAN_FLAGS, "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, foldedSubmit] },
    );
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(receipt);
    expectRelayedRequest(
      result,
      foldedSubmit,
      JSON.stringify({ previewId: LOST_ID }),
    );
    expect(result.err).toEqual([
      "WARNING: 1 of 3 comments were folded into the review body because GitHub rejected their anchors",
    ]);
  });

  it("submit with convenience flags previews a comment-less review", async () => {
    const result = await runCliOffline(
      [
        "submit",
        "7",
        "--preview",
        "--outcome",
        "approve",
        "--body",
        "lgtm",
        ...SPAN_FLAGS,
        "--json",
      ],
      { routes: [OFFLINE_REPOS_ROUTE, preview] },
    );
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(preview.body);
    expectRelayedRequest(
      result,
      preview,
      JSON.stringify({ outcome: "approve", body: "lgtm" }),
    );
  });

  it("reply --body-file - reads stdin and drops one trailing newline", async () => {
    const receipt = JSON.stringify({ commentId: 987002 });
    const reply = {
      method: "POST",
      path: REPLY_PATH,
      status: 201,
      body: receipt,
    };
    const result = await runCliOffline(
      ["reply", "12345", "--pr", "7", "--body-file", "-", "--json"],
      { stdin: "multi\nline body\n", routes: [OFFLINE_REPOS_ROUTE, reply] },
    );
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(receipt);
    expectRelayedRequest(
      result,
      reply,
      JSON.stringify({ body: "multi\nline body" }),
    );
  });

  it("reply without a body source is a usage error before any request", async () => {
    const result = await runCliOffline([
      "reply",
      "12345",
      "--pr",
      "7",
      "--json",
    ]);
    expectRefusedBeforeRequest(result, "--body");
  });
});
