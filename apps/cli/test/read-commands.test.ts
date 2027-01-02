import { ApiErrorCodes, DIFF_MODE_HEADER, DiffModes } from "contract";
import {
  createArtifactStore,
  createGenerationProjection,
  GenerationKinds,
} from "persistence";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { createApiClient } from "../src/client";
import { runDelta } from "../src/commands/read/run";
import { ExitCodes } from "../src/exit";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import {
  BASE_SHA,
  BASE_URL,
  FIXTURE_BODY_VERSION,
  HEAD_SHA,
  SPAN_FLAGS,
} from "./harness/consts";
import { STUB_REPO_ID } from "./harness/github-stub";
import {
  OFFLINE_REPO_ID,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
} from "./harness/offline";
import {
  createOnlineCli,
  readWireBody,
  seedBriefedPr,
  TENANT,
  type OnlineCli,
} from "./harness/online";

const SPAN_MODE_HEADERS = { [DIFF_MODE_HEADER]: DiffModes.REVISION_SPAN };

const RAW_DIFF =
  "diff --git a/src/a.ts b/src/a.ts\n" +
  "--- a/src/a.ts\n" +
  "+++ b/src/a.ts\n" +
  "@@ -8,3 +8,5 @@\n" +
  " ctx\n" +
  "+added one\n" +
  "+added two\n" +
  " ctx\n" +
  " ctx\n" +
  "@@ -40,2 +42,2 @@\n" +
  " ctx\n" +
  " ctx\n" +
  "diff --git a/src/other.ts b/src/other.ts\n" +
  "--- a/src/other.ts\n" +
  "+++ b/src/other.ts\n" +
  "@@ -1,2 +1,3 @@\n" +
  " ctx\n" +
  "+x\n" +
  " ctx\n";

function stubGitHub(world: CliApiHarness): void {
  world.github.serve((url) => {
    if (url.includes("/compare/")) {
      return new Response(RAW_DIFF, {
        status: 200,
        headers: {
          "content-type": "application/vnd.github.v3.diff; charset=utf-8",
          date: new Date().toUTCString(),
        },
      });
    }
    // The conversation read travels the real path: the API mints an
    // installation token and asks GitHub's GraphQL, so the stub answers in
    // GitHub's own shapes rather than short-circuiting the port.
    if (url.endsWith("/access_tokens")) {
      return Response.json(
        {
          token: "ghs_installation_token",
          expires_at: "2099-01-01T00:00:00Z",
        },
        { status: 201 },
      );
    }
    if (url.endsWith("/graphql")) {
      return Response.json({
        data: {
          repository: {
            pullRequest: {
              reviewThreads: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [],
              },
              reviews: { pageInfo: { hasNextPage: false }, nodes: [] },
              comments: { pageInfo: { hasNextPage: false }, nodes: [] },
            },
          },
        },
      });
    }
    return undefined;
  });
}

const BRIEF_BODY = JSON.stringify({
  artifactKind: "brief",
  pr: { url: "https://github.com/octo/hello/pull/7" },
  summary: "test brief",
  changeGroups: [{ id: "grp-1", title: "Group one" }],
  chunks: [
    {
      id: "chunk-1",
      changeGroupId: "grp-1",
      file: "src/a.ts",
      addedRanges: [{ start: 10, end: 12 }],
      removedRanges: [],
    },
  ],
  productDiff: {
    availability: "available",
    changes: [
      {
        when: "a reviewer opens the brief",
        after: "the brief opens in full",
        affects: "user-flow",
        beforeSource: "not-shown",
        groupIds: ["grp-1"],
      },
    ],
    hasMore: false,
  },
});

describe("read commands over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  // One world for every test here: a test that writes a row or asserts a gate
  // verdict belongs in the per-test describe below, since it would leak.
  describe("reads over one shared brief seed", () => {
    beforeAll(async () => {
      world = await startCliApiHarness();
      stubGitHub(world);
      await seedBriefedPr(world, { body: BRIEF_BODY });
    });

    beforeEach(() => {
      cli = createOnlineCli(world);
    });

    afterAll(async () => {
      await world.close();
    });

    it("pr --json is byte-identical passthrough and TTY renders lines", async () => {
      const token = await cli.login();
      const list = await readWireBody(world, token, "/api/inbox");
      const listRun = await cli.run(["pr", "--json"]);
      expect(listRun.code).toBe(ExitCodes.OK);
      expect(listRun.out).toBe(list);

      const meta = await readWireBody(
        world,
        token,
        `/api/repos/${STUB_REPO_ID}/pulls/7`,
      );
      const metaRun = await cli.run(["pr", "7", "--json"]);
      expect(metaRun.code).toBe(ExitCodes.OK);
      expect(metaRun.out).toBe(meta);

      // TTY split: non-contractual rendering, but never raw JSON.
      const tty = await cli.run(["pr"]);
      expect(tty.code).toBe(ExitCodes.OK);
      expect(tty.out).toContain("octo/hello#7");
      expect(tty.out.startsWith("{")).toBe(false);
    });

    it("investigation returns only the stored span", async () => {
      await cli.login();
      const result = await cli.run(["shared-span", "7", "--json"]);
      expect(result.code).toBe(ExitCodes.OK);
      expect(JSON.parse(result.out)).toEqual({
        baseSha: BASE_SHA,
        headSha: HEAD_SHA,
        headIndex: 1,
      });
    });

    it("relays explanation availability for the stored span with requests off", async () => {
      const token = await cli.login();
      const response = await readWireBody(
        world,
        token,
        `/api/repos/${STUB_REPO_ID}/pulls/7/explanation?base=${BASE_SHA}&head=${HEAD_SHA}`,
      );
      const args = ["explanation", "show", "7", ...SPAN_FLAGS, "--json"];
      const result = await cli.run(args);

      expect(result.code).toBe(ExitCodes.OK);
      expect(result.out).toBe(response);
      expect(JSON.parse(result.out)).toMatchObject({ canRequest: false });
    });

    it("groups --json is the brief artifact body, verbatim", async () => {
      await cli.login();
      const result = await cli.run(["groups", "7", "--json"]);
      expect(result.code).toBe(ExitCodes.OK);
      expect(result.out).toBe(BRIEF_BODY);
    });

    it("conversation --json is verbatim passthrough", async () => {
      const token = await cli.login();
      const wire = await readWireBody(
        world,
        token,
        `/api/repos/${STUB_REPO_ID}/pulls/7/conversation`,
      );
      const result = await cli.run(["conversation", "7", "--json"]);
      expect(result.code).toBe(ExitCodes.OK);
      expect(result.out).toBe(wire);
    });

    it("diff relays the raw diff; --group keeps the group's whole hunks", async () => {
      await cli.login();

      const raw = await cli.run(["diff", "7"]);
      expect(raw.code).toBe(ExitCodes.OK);
      expect(raw.out).toBe(RAW_DIFF);
      expect(raw.err).toEqual([
        `diff mode: ${DiffModes.COMPARE}`,
        `revision 1 ${BASE_SHA.slice(0, 7)}..${HEAD_SHA.slice(0, 7)}`,
      ]);

      const filtered = await cli.run(["diff", "7", "--group", "grp-1"]);
      expect(filtered.code).toBe(ExitCodes.OK);
      expect(filtered.out).toContain("@@ -8,3 +8,5 @@");
      expect(filtered.out).toContain("+added two");
      expect(filtered.out).not.toContain("@@ -40,2 +42,2 @@");
      expect(filtered.out).not.toContain("src/other.ts");

      const unknown = await cli.run(["diff", "7", "--group", "nope"]);
      expect(unknown.code).toBe(ExitCodes.NOT_FOUND);
      expect(unknown.err[0]).toContain('change group "nope"');
    });
  });

  describe("reads over rows each test writes for itself", () => {
    beforeEach(async () => {
      world = await startCliApiHarness();
      stubGitHub(world);
      cli = createOnlineCli(world);
    });

    afterEach(async () => {
      await world.close();
    });

    it("saves, reads and clears one change on the exact span", async () => {
      await seedBriefedPr(world, { body: BRIEF_BODY });
      await cli.login();
      const id = "f05fd505-cbf8-45c8-893f-269e7d48a25d";
      const span = ["--base", BASE_SHA, "--head", HEAD_SHA, "--json"];
      const saved = await cli.run([
        "saved",
        "set",
        "7",
        id,
        "--group",
        "grp-1",
        ...span,
      ]);
      expect(saved.code).toBe(ExitCodes.OK);
      const listed = await cli.run(["saved", "list", "7", ...span]);
      expect(JSON.parse(listed.out)).toMatchObject({
        items: [{ id, version: 1 }],
      });
      const cleared = await cli.run([
        "saved",
        "clear",
        "7",
        id,
        "--expected-version",
        "1",
        ...span,
      ]);
      expect(JSON.parse(cleared.out)).toEqual({ version: 2 });
    });

    it("generation --json is verbatim and TTY renders the claims line", async () => {
      const { pullRequestId } = await seedBriefedPr(world, {
        body: BRIEF_BODY,
      });
      await createGenerationProjection(
        world.harness.handle,
        TENANT,
      ).upsertPending({
        pullRequestId,
        kind: GenerationKinds.BRIEF,
        headSha: HEAD_SHA,
        baselineSha: null,
      });
      const token = await cli.login();
      const claims = await readWireBody(
        world,
        token,
        `/api/repos/${STUB_REPO_ID}/pulls/7/generation`,
      );
      const jsonRun = await cli.run(["generation", "7", "--json"]);
      expect(jsonRun.code).toBe(ExitCodes.OK);
      expect(jsonRun.out).toBe(claims);

      const tty = await cli.run(["generation", "7"]);
      expect(tty.code).toBe(ExitCodes.OK);
      expect(tty.out).toBe(
        `PR 7 · head ${HEAD_SHA.slice(0, 7)} · pending · claims 0 of 3\n`,
      );
    });

    it("delta with explicit baseline and head wraps the artifact verbatim", async () => {
      const { pullRequestId } = await seedBriefedPr(world, {
        body: BRIEF_BODY,
      });
      const deltaBody = '{"artifactKind":"delta","changedGroups":[]}';
      await createArtifactStore(world.harness.handle, TENANT).deltas.write({
        pullRequestId,
        baselineSha: BASE_SHA,
        headSha: HEAD_SHA,
        provider: "anthropic",
        model: "claude-fable-5",
        effort: "high",
        bodyVersion: FIXTURE_BODY_VERSION,
        body: deltaBody,
      });
      await cli.login();

      const ok = await cli.run([
        "delta",
        "7",
        "--baseline",
        BASE_SHA,
        "--head",
        HEAD_SHA,
        "--json",
      ]);
      expect(ok.code).toBe(ExitCodes.OK);
      expect(JSON.parse(ok.out)).toEqual({
        available: true,
        baselineSha: BASE_SHA,
        headSha: HEAD_SHA,
        artifact: JSON.parse(deltaBody),
      });
      expect(ok.out).toContain(deltaBody);

      const missing = await cli.run([
        "delta",
        "7",
        "--baseline",
        "f".repeat(40),
        "--head",
        HEAD_SHA,
        "--json",
      ]);
      expect(missing.code).toBe(ExitCodes.NOT_FOUND);
      expect(missing.out).toBe("");
    });
  });
});

describe("groups over a scripted api", () => {
  it("reads the exact shared Brief without consulting personal PR metadata", async () => {
    const path = `/api/repos/${OFFLINE_REPO_ID}/pulls/7/brief?base=${BASE_SHA}&head=${HEAD_SHA}`;
    const result = await runCliOffline(
      ["groups", "7", "--json", "--base", BASE_SHA, "--head", HEAD_SHA],
      {
        routes: [
          OFFLINE_REPOS_ROUTE,
          { method: "GET", path, body: BRIEF_BODY },
        ],
      },
    );
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.requests.map((request) => request.path)).toEqual([
      "/api/repos",
      path,
    ]);
    expect(result.out).toBe(BRIEF_BODY);
  });

  it("exits 4 with an honest line while the brief is not generated", async () => {
    const result = await runCliOffline(["groups", "7", "--json"], {
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: `/api/repos/${OFFLINE_REPO_ID}/pulls/7`,
          body: JSON.stringify({
            baseSha: null,
            headSha: HEAD_SHA,
            briefAvailable: false,
            comparisons: {},
          }),
        },
      ],
    });
    expect(result.code).toBe(ExitCodes.NOT_FOUND);
    expect(result.out).toBe("");
    expect(result.err).toHaveLength(1);
    expect(result.err[0]).toBe(
      "no brief generated yet for PR 7; `mergebrief generation 7` shows where its generation stands",
    );
    expect(result.requests.map((request) => request.path)).toEqual([
      "/api/repos",
      `/api/repos/${OFFLINE_REPO_ID}/pulls/7`,
    ]);
  });
});

describe("pr <n> over a scripted api", () => {
  it("escapes a hostile span on its one line", async () => {
    const result = await runCliOffline(["pr", "7"], {
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: `/api/repos/${OFFLINE_REPO_ID}/pulls/7`,
          body: JSON.stringify({
            baseSha: "\u001B[2Jaaaa",
            headSha: HEAD_SHA,
            briefAvailable: true,
            comparisons: {},
          }),
        },
      ],
    });

    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).not.toContain("\u001B");
    expect(result.out).toContain("[U+001B][2Ja");
  });
  it("says a PR generates on every push on a line of its own", async () => {
    const result = await runCliOffline(["pr", "7"], {
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: `/api/repos/${OFFLINE_REPO_ID}/pulls/7`,
          body: JSON.stringify({
            baseSha: HEAD_SHA,
            headSha: HEAD_SHA,
            briefAvailable: true,
            generateEveryPush: true,
            comparisons: {},
          }),
        },
      ],
    });

    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toMatch(/\ngenerates on every push\n$/);
  });

  it("prints no every-push line while the switch is off", async () => {
    const result = await runCliOffline(["pr", "7"], {
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: `/api/repos/${OFFLINE_REPO_ID}/pulls/7`,
          body: JSON.stringify({
            baseSha: HEAD_SHA,
            headSha: HEAD_SHA,
            briefAvailable: true,
            generateEveryPush: false,
            comparisons: {},
          }),
        },
      ],
    });

    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).not.toContain("every push");
  });
});

describe("TTY renderings over a scripted api", () => {
  it("shared-span ends its line outside --json", async () => {
    const body = JSON.stringify({ baseSha: BASE_SHA, headSha: HEAD_SHA });
    const routes = [
      OFFLINE_REPOS_ROUTE,
      {
        method: "GET",
        path: `/api/repos/${OFFLINE_REPO_ID}/pulls/7/shared-span`,
        body,
      },
    ];

    const text = await runCliOffline(["shared-span", "7"], { routes });
    const json = await runCliOffline(["shared-span", "7", "--json"], {
      routes,
    });

    expect(text.out).toBe(`${body}\n`);
    expect(json.out).toBe(body);
  });

  const SPOOFED_TITLE = "Fix \u202Etxt.exe \u001B[2Jgone";
  const ESCAPED_TITLE = "Fix [U+202E]txt.exe [U+001B][2Jgone";

  it("escapes a PR title's bidi override and terminal controls", async () => {
    const result = await runCliOffline(["pr"], {
      routes: [
        {
          method: "GET",
          path: "/api/inbox",
          body: JSON.stringify({
            items: [
              {
                repoSlug: "acme/app",
                prNumber: 7,
                title: SPOOFED_TITLE,
                state: "open",
              },
              {
                repoSlug: "acme/app",
                prNumber: 8,
                title: "תיקון באג",
                state: "open",
              },
            ],
          }),
        },
      ],
    });

    expect(result.out).toBe(
      `acme/app#7\t${ESCAPED_TITLE}\topen\nacme/app#8\tתיקון באג\topen\n`,
    );
  });

  it("escapes a group title's bidi override and terminal controls", async () => {
    const span = `base=${BASE_SHA}&head=${HEAD_SHA}`;
    const pull = `/api/repos/${OFFLINE_REPO_ID}/pulls/7`;
    const result = await runCliOffline(["groups", "7"], {
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: pull,
          body: JSON.stringify({
            baseSha: BASE_SHA,
            headSha: HEAD_SHA,
            briefAvailable: true,
            revisions: [{ baseSha: BASE_SHA, headSha: HEAD_SHA, headIndex: 1 }],
            comparisons: {},
          }),
        },
        {
          method: "GET",
          path: `${pull}/brief?${span}`,
          body: JSON.stringify({
            changeGroups: [{ id: "grp-1", title: SPOOFED_TITLE }],
          }),
        },
      ],
    });

    expect(result.out).toBe(`grp-1\t${ESCAPED_TITLE}\n`);
  });
});

describe("diff --group over a scripted api", () => {
  function runMissingFiles(file: string) {
    const span = `base=${BASE_SHA}&head=${HEAD_SHA}`;
    const pull = `/api/repos/${OFFLINE_REPO_ID}/pulls/7`;
    return runCliOffline(["diff", "7", "--group", "grp-1"], {
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: pull,
          body: JSON.stringify({
            baseSha: BASE_SHA,
            headSha: HEAD_SHA,
            briefAvailable: true,
            revisions: [{ baseSha: BASE_SHA, headSha: HEAD_SHA, headIndex: 1 }],
            comparisons: {},
          }),
        },
        {
          method: "GET",
          path: `${pull}/brief?${span}`,
          body: JSON.stringify({
            chunks: [
              {
                id: "c1",
                changeGroupId: "grp-1",
                file,
                addedRanges: [{ start: 1, end: 1 }],
                removedRanges: [],
              },
            ],
          }),
        },
        {
          method: "GET",
          path: `${pull}/diff?${span}`,
          body: RAW_DIFF,
          headers: SPAN_MODE_HEADERS,
        },
      ],
    });
  }

  it("names a missing file with a bidi override by a visible escape", async () => {
    const result = await runMissingFiles("src/\u202Etxt.exe");

    expect(result.code).toBe(ExitCodes.GENERIC);
    expect(result.err).toHaveLength(1);
    expect(result.err[0]).toContain("(src/[U+202E]txt.exe)");
  });

  it("names a missing Hebrew path as it is", async () => {
    const result = await runMissingFiles("docs/שלום.md");

    expect(result.err[0]).toContain("(docs/שלום.md)");
  });
});

describe("diff over a scripted api", () => {
  const span = `base=${BASE_SHA}&head=${HEAD_SHA}`;
  const diffPath = `/api/repos/${OFFLINE_REPO_ID}/pulls/7/diff?${span}`;
  const argv = ["diff", "7", "--base", BASE_SHA, "--head", HEAD_SHA];

  it("names the revision span on the success-only channel", async () => {
    const notices: string[] = [];
    const result = await runCliOffline(argv, {
      successNotice: (line) => notices.push(line),
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: diffPath,
          body: RAW_DIFF,
          headers: SPAN_MODE_HEADERS,
        },
      ],
    });

    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(RAW_DIFF);
    expect(notices).toEqual([`diff mode: ${DiffModes.REVISION_SPAN}`]);
    expect(result.err).toEqual([]);
  });

  describe("on a terminal", () => {
    const PLANTED_DIFF =
      "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n" +
      "@@ -0,0 +1 @@\n+evil()\u001B[2K\n";
    const routes = [
      OFFLINE_REPOS_ROUTE,
      { method: "GET", path: diffPath, body: PLANTED_DIFF },
    ];

    it("colors the diff and escapes what the author planted", async () => {
      const result = await runCliOffline(argv, {
        routes,
        stdoutIsTerminal: true,
      });

      expect(result.code).toBe(ExitCodes.OK);
      expect(result.out).toContain("\u001B[32m+evil()[U+001B][2K\u001B[0m\n");
    });

    it("escapes without color under NO_COLOR", async () => {
      const result = await runCliOffline(argv, {
        routes,
        stdoutIsTerminal: true,
        env: { NO_COLOR: "1" },
      });

      expect(result.out).toContain("\n+evil()[U+001B][2K\n");
      expect(result.out).not.toContain("\u001B");
    });

    it("hands a set pager the escaped copy with no color", async () => {
      const paged: string[] = [];
      const result = await runCliOffline(argv, {
        routes,
        stdoutIsTerminal: true,
        pager: async (text) => {
          paged.push(text);
        },
      });

      expect(paged).toEqual([PLANTED_DIFF.replace("\u001B", "[U+001B]")]);
      expect(result.out).toBe("");
    });

    it("keeps a pipe byte for byte", async () => {
      const result = await runCliOffline(argv, { routes });

      expect(result.out).toBe(PLANTED_DIFF);
    });
  });

  it("prints one error line for a refused span, its mode left out", async () => {
    const refusal = JSON.stringify({
      error: "too large",
      code: ApiErrorCodes.DIFF_TOO_LARGE,
    });
    const result = await runCliOffline(argv, {
      routes: [
        OFFLINE_REPOS_ROUTE,
        {
          method: "GET",
          path: diffPath,
          status: 413,
          body: refusal,
          headers: SPAN_MODE_HEADERS,
        },
      ],
    });

    expect(result.code).not.toBe(ExitCodes.OK);
    expect(result.out).toBe("");
    expect(result.err).toHaveLength(1);
  });

  it("prints no mode line when the server names none", async () => {
    const result = await runCliOffline(argv, {
      routes: [
        OFFLINE_REPOS_ROUTE,
        { method: "GET", path: diffPath, body: RAW_DIFF },
      ],
    });

    expect(result.code).toBe(ExitCodes.OK);
    expect(result.err).toEqual([]);
  });
});

function sinkPair() {
  const out: string[] = [];
  return {
    out,
    io: {
      stdout: (t: string) => out.push(t),
      stderr: () => undefined,
      successNotice: () => undefined,
      json: true,
    },
  };
}

describe("delta checkpoint resolution over controlled PR-meta bodies", () => {
  function controlledClient(meta: unknown, deltaBody?: string) {
    return createApiClient({
      fetch: async (input) => {
        if (input.includes("/delta?")) {
          if (deltaBody === undefined) {
            return Response.json({ error: "not found" }, { status: 404 });
          }
          return new Response(deltaBody, {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return Response.json(meta);
      },
      baseUrl: BASE_URL,
      token: "mergebrief_x",
    });
  }

  const READY_META = {
    baseSha: BASE_SHA,
    headSha: HEAD_SHA,
    briefAvailable: true,
    revisions: [{ baseSha: BASE_SHA, headSha: HEAD_SHA, headIndex: 1 }],
  };

  it.each([
    { when: "no checkpoint", comparisons: {}, reason: "no-checkpoint" },
    {
      when: "a comparison still pending",
      comparisons: { lastReview: { unavailable: "pending" } },
      reason: "pending",
    },
    {
      when: "a baseline the server lacks",
      comparisons: { lastReview: { unavailable: "baseline-unavailable" } },
      reason: "baseline-unavailable",
    },
    {
      when: "marks without a delta core",
      comparisons: {
        lastReview: { deltaAvailable: false, baselineSha: BASE_SHA },
      },
      reason: "delta-not-generated",
    },
    {
      when: "no change of the PR's own",
      comparisons: {
        lastReview: {
          deltaAvailable: false,
          deltaUnchanged: true,
          baselineSha: BASE_SHA,
        },
      },
      reason: "unchanged",
    },
  ])("$when reads unavailable, $reason", async ({ comparisons, reason }) => {
    const { out, io: sinks } = sinkPair();
    await runDelta(
      controlledClient({ ...READY_META, comparisons }),
      "1",
      7,
      {},
      sinks,
    );
    expect(JSON.parse(out.join(""))).toEqual({ available: false, reason });
  });

  it("a resolved checkpoint fetches the span and wraps the artifact", async () => {
    const { out, io: sinks } = sinkPair();
    const body = '{"artifactKind":"delta"}';
    await runDelta(
      controlledClient(
        {
          ...READY_META,
          comparisons: {
            lastReview: { deltaAvailable: true, baselineSha: BASE_SHA },
          },
        },
        body,
      ),
      "1",
      7,
      {},
      sinks,
    );
    const parsed = JSON.parse(out.join("")) as {
      available: boolean;
      baselineSha: string;
    };
    expect(parsed.available).toBe(true);
    expect(parsed.baselineSha).toBe(BASE_SHA);
  });
});
