// Surface-closeout tests: `generate` (URL-box generation, no confirm prompt)
// and `collaborators` (push-gated roster passthrough) against the REAL api
// app, in one world.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { HEAD_SHA } from "./harness/consts";
import { STUB_REPO_ID } from "./harness/github-stub";
import { createOnlineCli, REVIEWER_ID, type OnlineCli } from "./harness/online";

/** GitHub REST stub; the repo-by-id read carries push permission. */
function stubGitHub(world: CliApiHarness): void {
  world.github.serve((url) => {
    if (url.includes("/repos/octo/hello/pulls/7")) {
      return Response.json({
        head: { sha: HEAD_SHA },
        base: {
          sha: "c".repeat(40),
          repo: { id: STUB_REPO_ID, full_name: "octo/hello" },
        },
        state: "open",
        draft: false,
        merged: false,
        labels: [],
        title: "Add thing",
        body: "",
        html_url: "https://github.com/octo/hello/pull/7",
        commits: 3,
        user: { login: "octocat" },
        closed_at: null,
        updated_at: "2026-10-01T10:00:00Z",
        created_at: "2026-09-01T08:00:00Z",
      });
    }
    if (/\/repositories\/\d+$/.test(url)) {
      return Response.json({
        id: STUB_REPO_ID,
        full_name: "octo/hello",
        private: true,
        permissions: { push: true },
      });
    }
    // The roster now travels the real path: the API mints an installation
    // token and asks GitHub's GraphQL, so the stub answers in GitHub's own
    // shapes rather than short-circuiting the port.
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
            collaborators: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  login: "octocat",
                  name: null,
                  avatarUrl: "https://avatars.example/octocat",
                },
              ],
            },
          },
        },
      });
    }
    return undefined;
  });
}

const ROSTER = {
  collaborators: [
    { login: "octocat", avatarUrl: "https://avatars.example/octocat" },
  ],
  hasMore: false,
};

describe("generate + collaborators over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    const instanceDir = mkdtempSync(join(tmpdir(), "mb-instance-"));
    const configPath = join(instanceDir, "mergebrief.config.yaml");
    writeFileSync(
      configPath,
      `allowed:\n  users:\n    - ${String(REVIEWER_ID)}\n`,
    );
    world = await startCliApiHarness({ configPath });
    cli = createOnlineCli(world);
    stubGitHub(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("generate and collaborators relay their receipts verbatim", async () => {
    await cli.login();
    const generated = await cli.run([
      "generate",
      "https://github.com/octo/hello/pull/7",
      "--json",
    ]);
    expect(generated.err).toEqual([]);
    expect(generated.code).toBe(ExitCodes.OK);
    expect(generated.out).toBe(
      JSON.stringify({ repoId: String(STUB_REPO_ID), prNumber: 7 }),
    );

    const roster = await cli.run(["collaborators", "--json"]);
    expect(roster.err).toEqual([]);
    expect(roster.code).toBe(ExitCodes.OK);
    expect(roster.out).toBe(JSON.stringify(ROSTER));
  });
});
