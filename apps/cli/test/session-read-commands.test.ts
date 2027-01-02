import { createArtifactStore } from "persistence";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import {
  BASE_SHA,
  FIXTURE_BODY_VERSION,
  HEAD_SHA,
  SPAN_FLAGS,
} from "./harness/consts";
import { STUB_REPO_ID } from "./harness/github-stub";
import { expectRefusedBeforeRequest, runCliOffline } from "./harness/offline";
import {
  createOnlineCli,
  readWireBody,
  seedSessionedPr,
  TENANT,
  type OnlineCli,
} from "./harness/online";

const PREV_HEAD_SHA = "e".repeat(40);
const SPAN_QUERY = `base=${BASE_SHA}&head=${HEAD_SHA}`;

const REPO_CONFIG = JSON.stringify({ origin: "repo", files: [] });

/** A session on a brief with a repo config, plus the marks and the narrative the flat reads serve. */
async function seedSessionReads(world: CliApiHarness): Promise<void> {
  const { pullRequestId, briefId } = await seedSessionedPr(world, {
    repoConfig: REPO_CONFIG,
  });
  const store = createArtifactStore(world.harness.handle, TENANT);
  await store.comparisonMarks.write({
    pullRequestId,
    refs: { prevBase: "main", newBase: "main" },
    marks: { baselineSha: PREV_HEAD_SHA, headSha: HEAD_SHA, files: [] },
  });
  await store.revisionNarratives.write({
    pullRequestId,
    briefId,
    prevHeadSha: PREV_HEAD_SHA,
    headSha: HEAD_SHA,
    provider: "anthropic",
    model: "claude-fable-5",
    effort: "high",
    bodyVersion: FIXTURE_BODY_VERSION,
    body: JSON.stringify({ artifactKind: "narrative" }),
  });
}

describe("session read commands over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    world = await startCliApiHarness();
    cli = createOnlineCli(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("the four session reads are verbatim passthrough; TTY adds a newline", async () => {
    await seedSessionReads(world);
    const token = await cli.login();
    const pull = `/api/repos/${STUB_REPO_ID}/pulls/7`;
    const reads: [string[], string][] = [
      [["session", "7", ...SPAN_FLAGS], `${pull}/session?${SPAN_QUERY}`],
      [
        ["marks", "7", "--baseline", PREV_HEAD_SHA, "--head", HEAD_SHA],
        `${pull}/marks?baseline=${PREV_HEAD_SHA}&head=${HEAD_SHA}`,
      ],
      [
        ["narrative", "7", "--prev-head", PREV_HEAD_SHA, "--head", HEAD_SHA],
        `${pull}/narrative?prevHead=${PREV_HEAD_SHA}&head=${HEAD_SHA}`,
      ],
      [["context", "7", ...SPAN_FLAGS], `${pull}/brief-context?${SPAN_QUERY}`],
    ];
    for (const [argv, path] of reads) {
      const wire = await readWireBody(world, token, path);
      const result = await cli.run([...argv, "--json"]);
      expect(result.err).toEqual([]);
      expect(result.code).toBe(ExitCodes.OK);
      expect(result.out).toBe(wire);
    }

    const context = await cli.run(["context", "7", ...SPAN_FLAGS, "--json"]);
    expect(context.out).toContain('"repoConfig"');
    const tty = await cli.run(["session", "7", ...SPAN_FLAGS]);
    expect(tty.code).toBe(ExitCodes.OK);
    const sessionWire = await readWireBody(
      world,
      token,
      `${pull}/session?${SPAN_QUERY}`,
    );
    expect(tty.out).toBe(`${sessionWire}\n`);

    const latest = await cli.run(["session", "7", "--json"]);
    expect(latest.code).toBe(ExitCodes.OK);
    expect(latest.out).toBe(sessionWire);
    expect(latest.err[0]).toMatch(/^revision \d+ /);
  });
});

describe("session read span refusals before any request", () => {
  it.each([
    [
      ["marks", "7", "--head", HEAD_SHA],
      "--baseline and --head are required: name the comparison span (see `mergebrief pr <n> --json` revisions)",
    ],
    [
      ["narrative", "7", "--prev-head", PREV_HEAD_SHA],
      "--prev-head and --head are required: name the revision hop (see `mergebrief pr <n> --json` revisions)",
    ],
    [["context", "7", "--base", BASE_SHA], "--base and --head"],
  ])("%j exits 2 with one line naming its flags", async (argv, line) => {
    const result = await runCliOffline([...argv, "--json"]);
    expectRefusedBeforeRequest(result, line);
  });
});
