// The first brief's short window gives way to the usual one in a repository
// whose new pull requests keep getting a second push between the two.
import { beforeEach, describe, expect, it } from "vitest";
import type { Mutable } from "types";
import { PrStates } from "types/pull-requests";
import {
  createIngestRoutines,
  type TriggerGenerationInput,
} from "../src/stores/ingest";
import { parseTenantContext } from "../src/stores/scope-context";
import type { PgliteHarness } from "../src/testing";
import { isPullRequestRowId, isRepoId } from "../src/types";
import { brandWith, registerSharedPglite } from "./helpers";

const INSTALLATION = 100n;
const REPO = 200n;
const OPENING_SECONDS = 10;
const USUAL_SECONDS = 60;
const NEW_NUMBER = 50;

interface PastOpening {
  readonly number: number;
  /** Seconds from its first push to each later one. */
  readonly pushedAfter: readonly number[];
  readonly installationId?: bigint;
  readonly repoId?: bigint;
}

function makeSha(prNumber: number, push: number): string {
  return `${prNumber}a${push}`.padEnd(40, "0");
}

describe("the first brief's window", () => {
  const shared = registerSharedPglite();
  let harness: PgliteHarness;

  beforeEach(() => {
    harness = shared.harness;
  });

  async function trigger(
    { number, installationId = INSTALLATION, repoId = REPO }: PastOpening,
    push: number,
    openingDebounceSeconds?: number,
  ): Promise<void> {
    const ctx = parseTenantContext({ installationId });
    const input: Mutable<TriggerGenerationInput> = {
      pullRequest: {
        repoId: brandWith(isRepoId, repoId),
        prNumber: number,
        repoSlug: "acme/widgets",
        title: "feat: add widgets",
        state: PrStates.OPEN,
      },
      headSha: makeSha(number, push),
    };
    if (openingDebounceSeconds !== undefined) {
      input.openingDebounceSeconds = openingDebounceSeconds;
    }
    await createIngestRoutines(harness.handle, ctx).triggerGeneration(input);
  }

  async function storeOpenings(openings: readonly PastOpening[]) {
    for (const opening of openings) {
      for (const [push, seconds] of [0, ...opening.pushedAfter].entries()) {
        await trigger(opening, push);
        await harness.raw(
          `update generation set created_at = '2026-11-01T10:00:00Z'::timestamptz + interval '${seconds} seconds' where head_sha = '${makeSha(opening.number, push)}'`,
        );
      }
    }
    await harness.raw("delete from graphile_worker.jobs");
  }

  /** Opens a pull request and reads how far out its run was queued. */
  async function openAndReadWait(): Promise<number> {
    await trigger({ number: NEW_NUMBER, pushedAfter: [] }, 0, OPENING_SECONDS);
    const [job] = await harness.raw(
      "select round(extract(epoch from run_at - created_at))::int as wait from graphile_worker.jobs",
    );
    return Number(job?.["wait"]);
  }

  it("is short in a repository with no other pull request", async () => {
    expect(await openAndReadWait()).toBe(OPENING_SECONDS);
  });

  it("is the usual one once two openings got a push between the windows", async () => {
    await storeOpenings([
      { number: 1, pushedAfter: [30] },
      { number: 2, pushedAfter: [5, USUAL_SECONDS] },
    ]);

    expect(await openAndReadWait()).toBe(USUAL_SECONDS);
  });

  it.each<[string, PastOpening]>([
    ["came inside the short window", { number: 2, pushedAfter: [10] }],
    ["came after the usual window", { number: 2, pushedAfter: [61] }],
    ["followed a later push", { number: 2, pushedAfter: [600, 630] }],
    [
      "was in another repository",
      { number: 2, pushedAfter: [30], repoId: 201n },
    ],
    [
      "was in another installation",
      { number: 2, pushedAfter: [30], installationId: 101n },
    ],
  ])("stays short when the second push %s", async (_, other) => {
    await storeOpenings([{ number: 1, pushedAfter: [30] }, other]);

    expect(await openAndReadWait()).toBe(OPENING_SECONDS);
  });

  it("counts one opening once, however many pushes it got", async () => {
    await storeOpenings([{ number: 1, pushedAfter: [20, 30, 40] }]);

    expect(await openAndReadWait()).toBe(OPENING_SECONDS);
  });

  it("forgets a habit the ten newest pull requests no longer show", async () => {
    const early = [1, 2].map((number) => ({ number, pushedAfter: [30] }));
    const quiet = Array.from({ length: 9 }, (_, index) => ({
      number: index + 3,
      pushedAfter: [],
    }));
    await storeOpenings([...early, ...quiet]);

    expect(await openAndReadWait()).toBe(OPENING_SECONDS);
  });

  describe("waitForUsualWindow", () => {
    const OPENED = { number: NEW_NUMBER, pushedAfter: [] };
    const HEAD_SHA = makeSha(NEW_NUMBER, 0);

    /** Opens the pull request and starts its job `seconds` later. */
    async function openAndStartAfter(seconds: number) {
      await trigger(OPENED, 0, OPENING_SECONDS);
      await passSeconds(seconds);
      await harness.raw("update graphile_worker.jobs set locked_at = now()");
    }

    async function passSeconds(seconds: number): Promise<void> {
      await harness.raw(
        `update generation set created_at = created_at - interval '${seconds} seconds'`,
      );
    }

    async function waitForWindow(installationId = INSTALLATION) {
      const ctx = parseTenantContext({ installationId });
      const [row] = await harness.raw("select id from pull_request");
      return createIngestRoutines(harness.handle, ctx).waitForUsualWindow({
        pullRequestId: brandWith(
          isPullRequestRowId,
          BigInt(String(row?.["id"])),
        ),
        headSha: HEAD_SHA,
      });
    }

    async function readWaitingJobs() {
      return harness.raw(
        "select payload ->> 'head_sha' as head, round(extract(epoch from run_at - created_at))::int as wait from graphile_worker.jobs where locked_at is null",
      );
    }

    it("queues the head again for the end of the window", async () => {
      await openAndStartAfter(OPENING_SECONDS);

      expect(await waitForWindow()).toEqual({ waits: true });
      expect(await readWaitingJobs()).toEqual([
        { head: HEAD_SHA, wait: USUAL_SECONDS - OPENING_SECONDS },
      ]);
    });

    it("counts from the first push, not the newest", async () => {
      await openAndStartAfter(USUAL_SECONDS);
      await trigger(OPENED, 1);
      await harness.raw("delete from graphile_worker.jobs");

      expect(await waitForWindow()).toEqual({ waits: false });
    });

    it("leaves a newer push's waiting job as it is", async () => {
      await openAndStartAfter(OPENING_SECONDS);
      await trigger(OPENED, 1);

      expect(await waitForWindow()).toEqual({ waits: true });
      expect(await readWaitingJobs()).toEqual([
        { head: makeSha(NEW_NUMBER, 1), wait: USUAL_SECONDS },
      ]);
    });

    it("queues nothing once the window ended", async () => {
      await openAndStartAfter(USUAL_SECONDS);

      expect(await waitForWindow()).toEqual({ waits: false });
      expect(await readWaitingJobs()).toEqual([]);
    });

    it("queues nothing for another installation", async () => {
      await openAndStartAfter(OPENING_SECONDS);

      expect(await waitForWindow(101n)).toEqual({ waits: false });
      expect(await readWaitingJobs()).toEqual([]);
    });
  });

  it("rejects a negative or non-finite openingDebounceSeconds", async () => {
    for (const bad of [-1, Number.NaN]) {
      await expect(
        trigger({ number: NEW_NUMBER, pushedAfter: [] }, 0, bad),
      ).rejects.toThrow(RangeError);
    }
  });
});
