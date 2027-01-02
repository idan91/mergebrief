// Write-command tests: payload plumbing with the mutual-exclusion rule pinned,
// the one client-side shape check, receipt passthrough byte-fidelity against
// the REAL api app for submit -F and reply --body, and the file, flag and
// stdin arms over a scripted api that pins the body each one sends.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createArtifactStore,
  createTenantRepository,
  isInstallationId,
  isRepoId,
  isReviewerId,
  createTokenAuth,
  type KeyProvider,
  type ReviewerId,
  type TenantContext,
} from "persistence";
import { seedGrant, type PgliteHarness } from "persistence/testing";
import { PrStates, ReviewOutcomes, AccessLevels } from "types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { KEY_REF, startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_URL, FIXTURE_BODY_VERSION } from "./harness/consts";
import { STUB_INSTALLATION_ID } from "./harness/github-stub";
import {
  expectRefusedBeforeRequest,
  expectRelayedRequest,
  OFFLINE_REPO_ID,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
} from "./harness/offline";
import { runCli } from "../src/program";
import type { CliDeps } from "../src/types";

const INSTALLATION_ID = STUB_INSTALLATION_ID;
const REVIEWER_ID = 555;
const REPO_A = 42001;
const COMMIT = "c".repeat(40);
const BASE = "d".repeat(40);
const SPAN = ["--base", BASE, "--head", COMMIT];
const PULL_PATH = `/api/repos/${OFFLINE_REPO_ID}/pulls/7`;
const SUBMIT_PATH = `${PULL_PATH}/review/confirm?base=${BASE}&head=${COMMIT}`;
const REPLY_PATH = `${PULL_PATH}/comments/12345/replies`;
const SUBMIT_RECEIPT = JSON.stringify({
  reviewId: 987001,
  commentsDegraded: false,
  commentsFolded: 0,
  commentsTotal: 0,
});

function brand<T extends bigint>(
  guard: (v: bigint) => v is T,
  value: number,
): T {
  const asBigInt = BigInt(value);
  if (!guard(asBigInt)) {
    throw new Error("bad branded id");
  }
  return asBigInt;
}
const CTX: TenantContext = {
  installationId: brand(isInstallationId, INSTALLATION_ID),
};
const REVIEWER: ReviewerId = brand(isReviewerId, REVIEWER_ID);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      date: new Date().toUTCString(),
    },
  });
}

describe("write commands over the real api app", () => {
  let world: CliApiHarness;
  let harness: PgliteHarness;
  let kp: KeyProvider;
  let appFetch: CliDeps["fetch"];
  let configDir: string;
  let cacheDir: string;

  beforeEach(async () => {
    world = await startCliApiHarness();
    harness = world.harness;
    kp = world.keyProvider;
    appFetch = world.fetch;
    configDir = mkdtempSync(join(tmpdir(), "mb-config-"));
    cacheDir = mkdtempSync(join(tmpdir(), "mb-cache-"));
    world.github.serve((url) => {
      if (
        url.includes("/user/installations/") &&
        url.includes("/repositories")
      ) {
        return jsonResponse({
          total_count: 1,
          repositories: [{ id: REPO_A, full_name: "octo/hello" }],
        });
      }
      if (/\/repositories\/\d+$/.test(url)) {
        return jsonResponse({
          id: REPO_A,
          full_name: "octo/hello",
          private: true,
        });
      }
      if (/\/repos\/[^/]+\/[^/]+\/pulls\/\d+$/.test(url)) {
        return jsonResponse({
          base: {
            sha: BASE,
            repo: { id: REPO_A, full_name: "octo/hello", private: true },
          },
          head: { sha: COMMIT, ref: "branch", repo: null },
          state: "open",
          labels: [],
          user: { login: "author" },
          closed_at: null,
        });
      }
      if (/\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/reviews$/.test(url)) {
        return jsonResponse({ id: 987001, node_id: "PRR_stub" });
      }
      // URL-only dispatch: one payload satisfies both the thread and the
      // submit mutation parsers.
      if (url.endsWith("/graphql")) {
        return jsonResponse({
          data: {
            addPullRequestReviewThread: { thread: { id: "PRRT_stub" } },
            submitPullRequestReview: { pullRequestReview: { id: "PRR_stub" } },
          },
        });
      }
      if (
        /\/pulls\/comments\/\d+\/replies$/.test(url) ||
        /\/comments\/\d+\/replies$/.test(url)
      ) {
        return jsonResponse({ id: 987002 }, 201);
      }
      return jsonResponse({ message: "unexpected endpoint" }, 404);
    });
  });

  afterEach(async () => {
    await world.close();
  });

  async function seedToken(): Promise<string> {
    const plaintext = `mergebrief_${randomBytes(32).toString("base64url")}`;
    const grant = await seedGrant(harness.handle, {
      userId: REVIEWER,
      accessToken: "ghu_ACCESS",
      refreshToken: "ghr_REFRESH",
      keyProvider: kp,
      keyRef: KEY_REF,
      refreshExpiresAt: new Date("2027-01-01T00:00:00Z"),
    });
    await createTokenAuth(harness.handle).mintToken({
      scope: AccessLevels.EXTERNAL_WRITE,
      userId: REVIEWER,
      name: "ci-token",
      tokenHash: createHash("sha256").update(plaintext).digest("hex"),
      grantId: grant.id,
      expiresAt: null,
    });
    return plaintext;
  }

  /**
   * The PR and the brief the submit names.
   */
  async function seedPr(): Promise<void> {
    const repo = createTenantRepository(harness.handle, CTX);
    await repo.pullRequests.upsert({
      repoId: brand(isRepoId, REPO_A),
      prNumber: 7,
      repoSlug: "octo/hello",
      title: "PR 7",
      state: PrStates.OPEN,
    });
    const pr = await repo.pullRequests.getByNumber(brand(isRepoId, REPO_A), 7);
    if (pr === undefined) {
      throw new Error("seedPr: pr missing");
    }
    const brief = await createArtifactStore(harness.handle, CTX).briefs.write({
      pullRequestId: pr.id,
      baseSha: BASE,
      headSha: COMMIT,
      headIndex: 1,
      commitCount: 1,
      provider: "anthropic",
      model: "claude",
      effort: "high",
      bodyVersion: FIXTURE_BODY_VERSION,
      body: "{}",
      usedGroupIds: [],
    });
    const written = await repo.reviewSessions.setOutcome(
      { briefId: brief.id, reviewerId: REVIEWER },
      ReviewOutcomes.COMMENT,
    );
    if (!written.ok) {
      throw new Error("seedPr: session seed failed");
    }
  }

  interface Run {
    readonly code: number;
    readonly out: string;
    readonly err: string[];
  }

  async function run(argv: string[], stdin?: string): Promise<Run> {
    const out: string[] = [];
    const err: string[] = [];
    const token = await seedToken();
    const code = await runCli(argv, {
      fetch: appFetch,
      env: { MERGEBRIEF_TOKEN: token },
      configDir,
      cacheDir,
      stdout: (t) => out.push(t),
      stderr: (l) => err.push(l),
      readStdin: async () => {
        if (stdin === undefined) {
          throw new Error("stdin not expected");
        }
        return stdin;
      },
      gitOriginUrl: () => "git@github.com:octo/hello.git",
    });
    return { code, out: out.join(""), err };
  }

  async function login(): Promise<void> {
    const token = await seedToken();
    const code = await runCli(
      ["auth", "login", "--base-url", BASE_URL, "--json"],
      {
        fetch: appFetch,
        env: {},
        configDir,
        cacheDir,
        stdout: () => undefined,
        stderr: () => undefined,
        readStdin: async () => `${token}\n`,
        gitOriginUrl: () => undefined,
      },
    );
    expect(code).toBe(ExitCodes.OK);
  }

  it("submit -F reads stdin and passes the receipt through verbatim", async () => {
    await seedPr();
    await login();
    const payload = JSON.stringify({ outcome: "comment", body: "looks fine" });
    const preview = await run(
      ["submit", "7", "--preview", "-F", "-", ...SPAN, "--json"],
      payload,
    );
    expect(preview.code).toBe(ExitCodes.OK);
    const { previewId, body } = JSON.parse(preview.out);
    expect(body).toContain("Submitted with MergeBrief");
    const result = await run([
      "submit",
      "7",
      "--confirm",
      previewId,
      ...SPAN,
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
    await seedPr();
    await login();
    const result = await run([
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
    path: `${PULL_PATH}/review/preview?base=${BASE}&head=${COMMIT}`,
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
    const result = await runCliOffline(["submit", "7", ...flags, ...SPAN], {
      stdin: '{"outcome":"approve"}',
    });
    expect(result.code).toBe(ExitCodes.USAGE);
    expect(result.requests).toEqual([]);
  });

  it.each([
    '{"previewId":"not-a-preview-request"}',
    '{"outcome":"approve","includeReceipt":"true"}',
    '{"outcome":"comment","comments":[]}',
  ])("rejects invalid preview JSON before transport %s", async (stdin) => {
    const result = await runCliOffline(
      ["submit", "7", "--preview", "-F", "-", ...SPAN],
      { stdin },
    );
    expectRefusedBeforeRequest(result, "preview payload");
  });

  it("checks one uncertain attempt without sending another review", async () => {
    const id = "953c672a-8db2-477e-aaa8-defbc1b5db82";
    const status = {
      method: "GET",
      path: `${PULL_PATH}/review/attempts/${id}?base=${BASE}&head=${COMMIT}`,
      body: '{"confirmed":false,"deliveryUncertain":true,"requiresNewPreview":false}',
    };
    const result = await runCliOffline(
      ["reviews", "7", "--attempt", id, ...SPAN, "--json"],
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
      path: `${PULL_PATH}/reviews/shared?base=${BASE}&head=${COMMIT}`,
      body: '{"reviews":[{"reviewId":19,"body":"published"}]}',
    };
    const result = await runCliOffline(["reviews", "7", ...SPAN, "--json"], {
      routes: [OFFLINE_REPOS_ROUTE, history],
    });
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
        ...SPAN,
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
        ...SPAN,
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
  const PREVIEW_ARGS = ["submit", "7", "--preview", "--body", "ok", ...SPAN];
  const CONFIRM_ARGS = ["submit", "7", "--confirm", LOST_ID, ...SPAN];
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
    await runCliOffline(["submit", "7", "--confirm", other, ...SPAN], {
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
      ["submit", "7", "--confirm", LOST_ID, ...SPAN, "--json"],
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
        ...SPAN,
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
