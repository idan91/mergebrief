import type { GenerateRequest, Generation, Generator } from "generators";
import { describe, expect, it, vi } from "vitest";
import type { z } from "zod/v4";
import { generateBrief } from "../../src/generation/brief";
import type {
  MultiCallHooks,
  PartKey,
} from "../../src/generation/multi-call/types";
import type { Brief } from "../../src/types";
import type { RecordedRequest } from "../helpers";
import {
  answerDetail,
  grouping,
  LOCKFILE_DIFF,
  makeFile,
  makeGroup,
  makeOptions,
  pr,
} from "./fixtures/multi-call-pr";

/**
 * When the detail calls leave: call 1 writes the shared prefix to the
 * provider's cache, and the rest go once its answer starts.
 */

const LANES = 3;
const PATHS = ["a", "b", "c", "d", "e"].map((name) => `src/${name}.ts`);
/** Two files' hunks never fit one batch, so each file is a detail call. */
const HUNKS_PER_FILE = 50;

const wideGrouping = {
  ...grouping,
  changeGroups: PATHS.map((_, index) => makeGroup(`g${index + 1}`)),
  hunkMap: PATHS.map((_, index) => ({
    groupId: `g${index + 1}`,
    hunks: [`f${index + 1}`, ...(index === 0 ? [`f${PATHS.length + 1}`] : [])],
  })),
  readingOrder: undefined,
};
const widePr = {
  ...pr,
  diff:
    PATHS.map((path) => makeFile(path, HUNKS_PER_FILE)).join("") +
    LOCKFILE_DIFF,
};

/** One detail call the test answers by hand. */
interface OpenCall {
  readonly request: RecordedRequest;
  startAnswer(): void;
  finish(): void;
  fail(error: Error): void;
}

class ManualGenerator implements Generator {
  readonly requests: RecordedRequest[] = [];
  readonly open = new Map<string, OpenCall>();

  /** Without `signals` the adapter never tells that an answer started. */
  constructor(private readonly signals: boolean) {}

  origin(effort: Generation["effort"]): Generation {
    return { provider: "fake", model: "fake-model", effort };
  }

  get labels(): string[] {
    return this.requests.map((request) => request.label);
  }

  async generate<S extends z.ZodType>(
    req: GenerateRequest<S>,
  ): Promise<z.infer<S>> {
    const request: RecordedRequest = {
      label: req.label,
      system: req.system,
      user: req.user,
      effort: req.effort,
      schema: req.schema,
      salvageFields: req.salvageFields ?? [],
    };
    if (req.userPrefix !== undefined) {
      request.userPrefix = req.userPrefix;
    }
    if (req.label === "grouping") {
      return req.schema.parse(wideGrouping);
    }
    this.requests.push(request);
    await new Promise<void>((resolve, reject) => {
      this.open.set(req.label, {
        request,
        startAnswer: () => {
          if (this.signals) {
            req.onResponseStart?.();
          }
        },
        finish: resolve,
        fail: reject,
      });
    });
    return req.schema.parse(answerDetail(request));
  }

  get(label: string): OpenCall {
    const call = this.open.get(label);
    if (call === undefined) {
      throw new Error(`${label} was not sent`);
    }
    return call;
  }
}

interface Run {
  readonly settled: Promise<PromiseSettledResult<{ brief: Brief }>>;
  readonly stored: Map<PartKey, unknown>;
}

function startRun(
  generator: Generator,
  stored = new Map<PartKey, unknown>(),
): Run {
  const hooks: MultiCallHooks = {
    loadPart: async (key) => stored.get(key),
    onPartDone: async (key, body) => {
      stored.set(key, body);
    },
  };
  const run = generateBrief(
    makeOptions(generator, {
      detailConcurrency: LANES,
      multiCallHooks: hooks,
      pr: widePr,
    }),
  );
  const settled = Promise.allSettled([run]).then(([result]) => result);
  return { settled, stored };
}

/** Lets every promise already able to settle do so. */
async function settleMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function waitForCalls(
  generator: ManualGenerator,
  count: number,
): Promise<void> {
  await vi.waitFor(() => expect(generator.labels).toHaveLength(count));
  await settleMicrotasks();
}

/** Answers every open call, and those sent meanwhile, until the run ends. */
async function finishAll(generator: ManualGenerator, run: Run) {
  const answering = setInterval(() => {
    for (const call of generator.open.values()) {
      call.startAnswer();
      call.finish();
    }
  }, 0);
  const result = await run.settled;
  clearInterval(answering);
  return result;
}

describe("the detail calls of a multi-call run", () => {
  it("fill the lanes once call 1's answer starts", async () => {
    const generator = new ManualGenerator(true);
    const run = startRun(generator);
    await waitForCalls(generator, 1);
    expect(generator.labels).toEqual(["detail:1"]);

    generator.get("detail:1").startAnswer();
    await waitForCalls(generator, LANES);

    expect(generator.labels).toEqual(["detail:1", "detail:2", "detail:3"]);
    expect((await finishAll(generator, run)).status).toBe("fulfilled");
    expect(generator.labels).toHaveLength(PATHS.length);
  });

  it("wait for call 1 to end when the adapter never signals", async () => {
    const generator = new ManualGenerator(false);
    const run = startRun(generator);
    await waitForCalls(generator, 1);

    generator.get("detail:1").startAnswer();
    await settleMicrotasks();
    expect(generator.labels).toEqual(["detail:1"]);
    generator.get("detail:1").finish();
    await waitForCalls(generator, 1 + LANES);

    expect((await finishAll(generator, run)).status).toBe("fulfilled");
  });

  it("are not sent when call 1 fails before its answer starts", async () => {
    const generator = new ManualGenerator(true);
    const run = startRun(generator);
    await waitForCalls(generator, 1);
    const failure = new Error("provider down");

    generator.get("detail:1").fail(failure);

    expect(await run.settled).toEqual({ status: "rejected", reason: failure });
    expect(generator.labels).toEqual(["detail:1"]);
  });

  it("already sent are stored when call 1 fails, and the retry reuses them", async () => {
    const generator = new ManualGenerator(true);
    const run = startRun(generator);
    await waitForCalls(generator, 1);
    generator.get("detail:1").startAnswer();
    await waitForCalls(generator, LANES);
    const failure = new Error("stream cut");

    generator.get("detail:1").fail(failure);
    generator.get("detail:2").finish();
    generator.get("detail:3").finish();

    expect(await run.settled).toEqual({ status: "rejected", reason: failure });
    // The lanes beside call 1 are the most a failure can have paid for early.
    expect(generator.labels).toHaveLength(LANES);
    const retry = new ManualGenerator(true);
    const retried = await finishAll(retry, startRun(retry, run.stored));
    expect(retried.status).toBe("fulfilled");
    expect(retry.labels).toEqual(["detail:1", "detail:4", "detail:5"]);
  });

  it("in flight when another fails finish and store before the run ends", async () => {
    const generator = new ManualGenerator(true);
    const run = startRun(generator);
    await waitForCalls(generator, 1);
    generator.get("detail:1").startAnswer();
    await waitForCalls(generator, LANES);
    const failure = new Error("detail:3 failed");
    const onSettled = vi.fn();
    void run.settled.then(onSettled);

    generator.get("detail:3").fail(failure);
    await settleMicrotasks();
    expect(onSettled).not.toHaveBeenCalled();
    generator.get("detail:1").finish();
    generator.get("detail:2").finish();

    const result = await run.settled;
    expect(result.status === "rejected" && result.reason).toBe(failure);
    expect([...run.stored.keys()]).toEqual([
      "grouping",
      "detail:1",
      "detail:2",
    ]);
    expect(generator.labels).toHaveLength(LANES);
  });

  it("stop with call 1 when the run is cancelled", async () => {
    const generator = new ManualGenerator(true);
    const run = startRun(generator);
    await waitForCalls(generator, 1);
    generator.get("detail:1").startAnswer();
    await waitForCalls(generator, LANES);
    const abort = new Error("aborted");

    for (const call of generator.open.values()) {
      call.fail(abort);
    }

    expect(await run.settled).toEqual({ status: "rejected", reason: abort });
    expect(generator.labels).toHaveLength(LANES);
    expect([...run.stored.keys()]).toEqual(["grouping"]);
  });

  it("start at once over a stored call 1", async () => {
    const seeding = new ManualGenerator(true);
    const seed = startRun(seeding);
    await waitForCalls(seeding, 1);
    await finishAll(seeding, seed);
    const stored = new Map(
      [...seed.stored].filter(([key]) =>
        ["grouping", "detail:1"].includes(key),
      ),
    );

    const generator = new ManualGenerator(true);
    const run = startRun(generator, stored);
    await waitForCalls(generator, LANES);

    expect(generator.labels).toEqual(["detail:2", "detail:3", "detail:4"]);
    expect((await finishAll(generator, run)).status).toBe("fulfilled");
  });

  it("send the same requests and give the same brief either way", async () => {
    const signalling = new ManualGenerator(true);
    const early = startRun(signalling);
    await waitForCalls(signalling, 1);
    signalling.get("detail:1").startAnswer();
    await waitForCalls(signalling, LANES);
    // Out of order on purpose: the later calls end before call 1.
    signalling.get("detail:3").finish();
    signalling.get("detail:2").finish();
    await settleMicrotasks();
    const earlyBrief = await finishAll(signalling, early);

    const silent = new ManualGenerator(false);
    const late = startRun(silent);
    await waitForCalls(silent, 1);
    const lateBrief = await finishAll(silent, late);

    expect(earlyBrief).toEqual(lateBrief);
    expect(signalling.requests.map(({ schema: _, ...sent }) => sent)).toEqual(
      silent.requests.map(({ schema: _, ...sent }) => sent),
    );
  });
});
