import { describe, expect, it, vi } from "vitest";
import { FakeFailures } from "github/testing";
import { requeueStrandedHeads } from "persistence";
import {
  harness,
  HEAD_1,
  interceptInstallationRepo,
  makeGitHub,
  makeTask,
  setUpHarness,
  trigger,
} from "./helpers";

setUpHarness();

const POLL_MS = 5;
const SEEN_WAIT = { timeout: 4_000, interval: POLL_MS };

async function readLastSeen(): Promise<unknown> {
  const rows = await harness.raw(
    "select unclaimed_run_seen_at::text as seen from generation",
  );
  return rows[0]?.["seen"];
}

describe("generate task, before its claim", () => {
  it("keeps its head from a second job while GitHub holds its first read", async () => {
    const { payload } = await trigger(HEAD_1);
    await harness.raw(
      "update graphile_worker.jobs set attempts = 1, locked_at = now() - interval '3 minutes'",
    );
    const github = makeGitHub(HEAD_1);
    const requeued: number[] = [];
    interceptInstallationRepo(github, (client) => ({
      ...client,
      async fetchPullRequest(prNumber) {
        if (requeued.length === 0) {
          await vi.waitFor(async () => {
            expect(await readLastSeen()).not.toBeNull();
          }, SEEN_WAIT);
          requeued.push(await requeueStrandedHeads(harness.handle));
        }
        return client.fetchPullRequest(prNumber);
      },
    }));

    await makeTask({ github, headPollIntervalMs: POLL_MS })(payload);

    expect(requeued).toEqual([0]);
  });

  it("stops reporting once a run ends without a claim", async () => {
    const { payload } = await trigger(HEAD_1);
    const github = makeGitHub(HEAD_1);
    github.failOn("fetchPullRequest", FakeFailures.NOT_FOUND);
    interceptInstallationRepo(github, (client) => ({
      ...client,
      async fetchPullRequest(prNumber) {
        await vi.waitFor(async () => {
          expect(await readLastSeen()).not.toBeNull();
        }, SEEN_WAIT);
        return client.fetchPullRequest(prNumber);
      },
    }));
    await makeTask({ github, headPollIntervalMs: POLL_MS })(payload);
    const lastSeen = await readLastSeen();

    await new Promise((resolve) => setTimeout(resolve, POLL_MS * 10));

    expect(await readLastSeen()).toBe(lastSeen);
  });
});
