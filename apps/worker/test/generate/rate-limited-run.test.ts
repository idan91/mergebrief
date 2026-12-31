// A generate job whose provider refuses calls for their rate: the wait stays
// inside the job's one attempt, and a push, a shutdown or a limit that never
// clears ends the run as it would end any other in-flight call.
import { setTimeout as sleep } from "node:timers/promises";
import type { Generator } from "generators";
import { createArtifactStore, createGenerationProjection } from "persistence";
import { GenerationFailureCodes, GenerationStatuses } from "types/generations";
import { describe, expect, it } from "vitest";
import {
  createRateLimitGate,
  gateGenerator,
  type RateLimitWaits,
} from "../../src/rate-limit-gate";
import {
  BASE,
  captureLogger,
  countStartedRuns,
  ctx,
  harness,
  HEAD_1,
  HEAD_2,
  LAST_ATTEMPT,
  makeGitHub,
  makeInOrderGrouping,
  makeMultiCallGitHub,
  makeRateLimitError,
  makeTarget,
  makeTask,
  PR_REF,
  readRowStatus,
  setUpHarness,
  stubAdapter,
  stubGenerator,
  stubThreeGroupGenerator,
  trigger,
} from "./helpers";

setUpHarness();

const WAITS: RateLimitWaits = {
  firstPauseMs: 4,
  maxPauseMs: 16,
  giveUpMs: 60_000,
  pollMs: 1,
};
const HEAD_POLL_MS = 5;
const CALL_MS = 5;
const DETAIL_LANES = 8;
const PROVIDER_STREAMS = 2;

function openGate(generator: Generator, waits = WAITS): Generator {
  const gate = createRateLimitGate(captureLogger().logger, waits);
  return gateGenerator(stubAdapter(generator), gate);
}

/** Refuses its first `count` calls for their rate, running `onRefusal` before each. */
function refuseCalls(
  generator: Generator,
  count: number,
  onRefusal: () => void = () => {},
): Generator {
  let refused = 0;
  return {
    origin: generator.origin,
    async generate(req) {
      if (refused < count) {
        refused += 1;
        onRefusal();
        throw makeRateLimitError();
      }
      return generator.generate(req);
    },
  };
}

/** Serves `streams` calls at once and refuses the rest for their rate. */
function limitStreams(generator: Generator, streams: number) {
  const seen = { refused: 0 };
  let open = 0;
  const limited: Generator = {
    origin: generator.origin,
    async generate(req) {
      if (open >= streams) {
        seen.refused += 1;
        throw makeRateLimitError();
      }
      open += 1;
      try {
        await sleep(CALL_MS);
        return await generator.generate(req);
      } finally {
        open -= 1;
      }
    },
  };
  return { limited, seen };
}

describe("a run the provider's rate limit holds", () => {
  it("stores its brief in one attempt and counts one unit", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const generator = stubGenerator();
    const refusing = refuseCalls(generator, 2);

    await makeTask({ generator: openGate(refusing), dailyCap: 1 })(payload);

    expect(generator.calls).toEqual(["brief"]);
    expect(await countStartedRuns()).toBe(1);
    expect(await readRowStatus(pr, HEAD_1)).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("ends superseded when a push lands while its call waits", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const github = makeGitHub(HEAD_1);
    const generator = stubGenerator();
    const refusing = refuseCalls(generator, Number.POSITIVE_INFINITY, () => {
      github.updatePullRequest(PR_REF, { headSha: HEAD_2 });
    });

    await makeTask({
      generator: openGate(refusing),
      github,
      headPollIntervalMs: HEAD_POLL_MS,
    })(payload);

    expect(await readRowStatus(pr, HEAD_1)).toBe(GenerationStatuses.SUPERSEDED);
    expect(generator.calls).toEqual([]);
  });

  it("releases its claim when a shutdown lands while its call waits", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const shutdown = new AbortController();
    const refusing = refuseCalls(
      stubGenerator(),
      Number.POSITIVE_INFINITY,
      () => shutdown.abort(),
    );

    await expect(
      makeTask({ generator: openGate(refusing) })(payload, {
        abortSignal: shutdown.signal,
      }),
    ).rejects.toThrow("aborted");

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.PENDING);
    expect(row?.runId).toBeNull();
  });

  it("ends failed for the rate limit when it never clears", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const refusing = refuseCalls(stubGenerator(), Number.POSITIVE_INFINITY);
    const generator = openGate(refusing, { ...WAITS, giveUpMs: 40 });

    await expect(
      makeTask({ generator })(payload, { job: LAST_ATTEMPT }),
    ).rejects.toThrow("429");

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.PROVIDER_RATE_LIMIT);
  });

  it("finishes every detail call of a brief in parts, each paid once", async () => {
    const paths = Array.from(
      { length: DETAIL_LANES * 2 },
      (_, index) => `src/file-${index}.ts`,
    );
    const { pr, payload } = await trigger(HEAD_1);
    const generator = stubThreeGroupGenerator(
      makeInOrderGrouping(paths.length),
    );
    const { limited, seen } = limitStreams(generator, PROVIDER_STREAMS);

    await makeTask({
      generator: openGate(limited),
      github: makeMultiCallGitHub(HEAD_1, paths),
      forceMultiCall: true,
      detailConcurrency: DETAIL_LANES,
    })(payload);

    const detailCalls = generator.calls.filter((label) =>
      label.startsWith("detail:"),
    );
    expect(seen.refused).toBeGreaterThan(0);
    expect(detailCalls).toHaveLength(DETAIL_LANES);
    expect(new Set(detailCalls).size).toBe(DETAIL_LANES);
    // The grouping call and one unit per detail call, however often refused.
    expect(await countStartedRuns()).toBe(1 + DETAIL_LANES);
    expect(
      await createArtifactStore(harness.handle, ctx).briefs.get(
        pr.id,
        BASE,
        HEAD_1,
      ),
    ).toBeDefined();
  });
});
