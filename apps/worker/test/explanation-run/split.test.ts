import { setTimeout as sleep } from "node:timers/promises";
import { digestPackets, JOIN_PROMPT } from "brief-core/explanation-join";
import { EXPLANATION_PROMPT_SHA256 } from "brief-core/explanation-answer";
import {
  buildExplanationPackets,
  type ExplanationPacket,
} from "brief-core/explanation-packet";
import { describe, expect, it } from "vitest";
import { createRateLimitGate, gateFetch } from "../../src/rate-limit-gate";
import { runExplanation } from "../../src/task/explanation-run";
import { captureLogger } from "../generate/helpers";
import {
  ANSWER,
  ID,
  RUN,
  UNVERIFIED,
  buildPacket,
  connection,
  inputs,
  makeDeps,
  makePacketInput,
  meter,
  makePrepared,
  makeResponse,
  usage,
} from "./helpers";

const JOIN = "join";
const TWO_PART_PADDING_PER_LINE = 600;
/** The wait ends inside the time, with too little of it left for a call. */
const LATE = { timeoutMs: 1_000, waitMs: 930 };
/** The parts of a `LATE` run have no time left, and the call that joins them has. */
const PARTS_OVER_MS = 800;

function makePart(number: number): ExplanationPacket {
  const built = buildPacket(`Part ${number}`, `${number}.ts`);
  const files = [`${number}.ts`];
  const group = { title: `Group ${number}`, summary: "", files };
  return { ...built, covers: { groups: [group], files } };
}

/** The part a request asks about, or the call that joins them. */
function readTarget(init: { readonly body: string }): number | typeof JOIN {
  const { input } = JSON.parse(init.body);
  return input.startsWith(JOIN_PROMPT)
    ? JOIN
    : Number(/Title: "Part (\d+)"/u.exec(input)?.[1]);
}

/** Puts every change in one section. */
function answerJoin(partCount: number): Response {
  const points = Array.from({ length: partCount * 2 }, (_, at) => at + 1);
  const section = { title: "Names", text: "How names change.", points };
  const reply = { headline: "All names change.", sections: [section] };
  return makeResponse(JSON.stringify(reply));
}

type Reply = () => Promise<Response>;

/** What each target answers, in turn. The last reply answers every further call. */
function openSplit(
  partCount: number,
  replies: Readonly<Record<string, readonly Reply[]>> = {},
  timeoutMs = 2_000,
) {
  const packets = Array.from({ length: partCount }, (_, at) =>
    makePart(at + 1),
  );
  const packetDigest = digestPackets(packets);
  const split = { ...inputs, packetDigest, parts: partCount, timeoutMs };
  const deps = makeDeps();
  deps.readQueued.mockResolvedValue(split);
  deps.reprepare.mockResolvedValue(makePrepared({ inputs: split, packets }));
  const asked: (number | typeof JOIN)[] = [];
  deps.fetch.mockImplementation(async (_url, init) => {
    const target = readTarget(init);
    const turn = asked.filter((other) => other === target).length;
    asked.push(target);
    const wanted = replies[target] ?? [];
    const reply = wanted[turn] ?? wanted.at(-1);
    if (reply) {
      return reply();
    }
    return target === JOIN ? answerJoin(partCount) : makeResponse();
  });
  return { deps, split, packets, asked };
}

const granted = { ok: true, value: { current: true } } as const;
const denied = { ok: false, error: "revoked" } as const;

/** Access holds for the first `count` checks, and what comes after them decides. */
function endAccess(
  { checkAccess }: ReturnType<typeof makeDeps>,
  count: number,
  after: () => Promise<typeof granted | typeof denied>,
) {
  for (let check = 0; check < count; check++) {
    checkAccess.mockResolvedValueOnce(granted);
  }
  checkAccess.mockImplementation(after);
}

async function deny() {
  return denied;
}

function readSettled({ settle }: ReturnType<typeof makeDeps>) {
  expect(settle).toHaveBeenCalledOnce();
  return settle.mock.calls[0]?.[2];
}

function countUsage(calls: number) {
  return {
    inputTokens: usage.inputTokens * calls,
    outputTokens: usage.outputTokens * calls,
    reasoningTokens: usage.reasoningTokens * calls,
  };
}

const refuse: Reply = async () => new Response("no", { status: 500 });
const misquote: Reply = async () => makeResponse(UNVERIFIED);
const hang: Reply = () => new Promise(() => undefined);

describe("an explanation in parts", () => {
  it("asks about every part, then stores one answer in sections", async () => {
    const { deps, split, packets, asked } = openSplit(3);

    await runExplanation(ID, deps);

    const texts = packets.map(({ packet }) => packet);
    expect(deps.dispatch).toHaveBeenCalledWith(ID, split, texts);
    expect(asked).toEqual([1, 2, 3, JOIN]);
    expect(deps.claimRetry).not.toHaveBeenCalled();
    const settled = readSettled(deps);
    expect(settled).toMatchObject({
      dispatch: "terminal",
      usage: countUsage(4),
      historical: false,
      failedParts: 0,
      answer: {
        headline: "All names change.",
        sections: [{ title: "Names", text: "How names change." }],
      },
    });
    const outcomes =
      settled && "answer" in settled ? settled.answer.outcomes : [];
    expect(outcomes).toHaveLength(6);
    expect(outcomes.every(({ first }) => first)).toBe(true);
  });

  it.each([1, 2])(
    "dispatches the shorter instructions for a part count of %i",
    async (count) => {
      const title = "Part 1";
      const limit = buildPacket(title).inputTokens - 1;
      const input = makePacketInput(title);
      const padding = count === 1 ? "" : "x".repeat(TWO_PART_PADDING_PER_LINE);
      const diff = input.diff.replace(/^\+(?!\+\+)/gmu, `+${padding}`);
      const result = await buildExplanationPackets(
        { ...input, diff },
        EXPLANATION_PROMPT_SHA256,
        meter,
        limit,
      );
      expect.assert(result.ok);
      const { packets } = result.value;
      expect(packets).toHaveLength(count);
      const { deps, split } = openSplit(packets.length);
      const queued = { ...split, packetDigest: digestPackets(packets) };
      deps.readQueued.mockResolvedValue(queued);
      deps.reprepare.mockResolvedValue(
        makePrepared({ inputs: queued, packets }),
      );
      await runExplanation(ID, deps);
      expect(deps.dispatch).toHaveBeenCalledOnce();
    },
  );

  it("stops a rebuilt part that is not the one the request was for", async () => {
    const { deps, split, packets } = openSplit(3);
    const [first, second] = packets;
    if (!first || !second) {
      throw new Error("no parts");
    }
    const changed = { inputs: split, packets: [first, second, second] };
    deps.reprepare.mockResolvedValue(makePrepared(changed));

    await runExplanation(ID, deps);

    expect(deps.stop).toHaveBeenCalledWith(ID, "superseded");
    expect(deps.dispatch).not.toHaveBeenCalled();
  });

  it("keeps no more calls out at once than the instance allows", async () => {
    let open = 0;
    let most = 0;
    const slow: Reply = async () => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 10));
      open -= 1;
      return makeResponse();
    };
    const parts = [1, 2, 3, 4, 5].map((part) => [part, [slow]]);
    const { deps } = openSplit(5, Object.fromEntries(parts));
    deps.readConcurrency.mockResolvedValue(3);

    await runExplanation(ID, deps);

    expect(most).toBe(3);
    expect(readSettled(deps)).toHaveProperty("answer");
  });
});

describe("a part that fails", () => {
  it.each([
    ["is refused", refuse],
    ["quotes code that is not there", misquote],
  ])("is asked about once more when it %s", async (_, fail) => {
    const answer: Reply = async () => makeResponse();
    const { deps, asked } = openSplit(3, { 2: [fail, answer] });

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, 2, JOIN]);
    expect(deps.claimRetry).toHaveBeenCalledExactlyOnceWith(
      ID,
      RUN,
      expect.objectContaining({ cause: "part" }),
    );
    const settled = readSettled(deps);
    expect(settled).toMatchObject({ failedParts: 0 });
    expect(settled).not.toHaveProperty("answer.unexplained");
  });

  it("is named in the answer when it fails twice", async () => {
    const { deps, asked } = openSplit(3, { 2: [misquote] });

    await runExplanation(ID, deps);

    expect(asked.filter((target) => target === 2)).toHaveLength(2);
    expect(deps.keepRejected).toHaveBeenCalledTimes(2);
    expect(readSettled(deps)).toMatchObject({
      usage: countUsage(5),
      failedParts: 1,
      answer: { unexplained: ["Group 2"], shortened: ["2.ts"] },
    });
  });

  it("is not asked about again once the daily cap is reached", async () => {
    const { deps, asked } = openSplit(3, { 2: [misquote] });
    deps.claimRetry.mockResolvedValue(false);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, JOIN]);
    expect(readSettled(deps)).toMatchObject({
      answer: { unexplained: ["Group 2"] },
    });
  });

  it("is not asked about again once the pull request moved on", async () => {
    const { deps } = openSplit(3, { 2: [misquote] });
    deps.fetch.mockImplementationOnce(async () => {
      const access = { ok: true, value: { current: false } } as const;
      deps.checkAccess.mockResolvedValue(access);
      return makeResponse();
    });

    await runExplanation(ID, deps);

    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(readSettled(deps)).toMatchObject({
      historical: true,
      answer: { unexplained: ["Group 2"] },
    });
  });

  it("does not hold the parts that were answered past their time", async () => {
    const { deps, asked } = openSplit(3, { 2: [hang] }, 400);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, JOIN]);
    const settled = readSettled(deps);
    expect(settled).toMatchObject({ answer: { unexplained: ["Group 2"] } });
    expect(settled).not.toHaveProperty("usage");
  });

  it("still gets its second call when most parts failed their first", async () => {
    const answer: Reply = async () => makeResponse();
    const flaky = [refuse, answer];
    const { deps, asked } = openSplit(3, { 1: flaky, 2: flaky });
    deps.readConcurrency.mockResolvedValue(1);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, 1, 2, JOIN]);
    expect(readSettled(deps)).toMatchObject({ failedParts: 0 });
  });

  it("ends the explanation once more than half failed twice", async () => {
    const failing = { 1: [misquote], 2: [misquote], 3: [misquote] };
    const { deps, asked } = openSplit(5, { ...failing, 4: [misquote] });
    deps.readConcurrency.mockResolvedValue(1);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, 4, 5, 1, 2, 3]);
    expect(deps.claimRetry).toHaveBeenCalledTimes(3);
    expect(readSettled(deps)).toEqual({
      dispatch: "terminal",
      reason: "no-verified-passage",
      usage: countUsage(8),
    });
  });

  it("counts a part no time was left for as not explained", async () => {
    const slow: Reply = async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return makeResponse();
    };
    const { deps, asked } = openSplit(4, { 1: [slow] }, 300);
    deps.readConcurrency.mockResolvedValue(1);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1]);
    expect(readSettled(deps)).toMatchObject({ reason: "timeout" });
  });
});

describe("a stop in the middle of the parts", () => {
  it("sends nothing more after a reply that holds a secret", async () => {
    const reply = { ...JSON.parse(ANSWER), headline: connection.apiKey };
    const leak: Reply = async () => makeResponse(JSON.stringify(reply));
    const { deps, asked } = openSplit(3, { 1: [leak] });
    deps.readConcurrency.mockResolvedValue(1);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1]);
    expect(deps.keepRejected).not.toHaveBeenCalled();
    expect(readSettled(deps)).toMatchObject({ reason: "output-secret" });
  });

  it("sends nothing if access is lost while waiting to start", async () => {
    const { deps, asked } = openSplit(2);
    deps.readConcurrency.mockImplementation(async () => {
      deps.checkAccess.mockResolvedValue(denied);
      return 2;
    });

    await runExplanation(ID, deps);

    expect(asked).toEqual([]);
    expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
  });

  it("checks access after a successful file read before the next part", async () => {
    const { deps, asked } = openSplit(3);
    deps.readConcurrency.mockResolvedValue(1);
    const read = deps.readFile.getMockImplementation();
    expect.assert(read);
    deps.readFile.mockImplementationOnce(async (...file) => {
      deps.checkAccess.mockResolvedValue(denied);
      return read(...file);
    });

    await runExplanation(ID, deps);

    expect(asked).toEqual([1]);
    expect(readSettled(deps)).toMatchObject({
      reason: "unavailable",
      usage: countUsage(1),
    });
  });

  it.each(["part", "join"])(
    "gives back an unsent %s retry if access is lost during its claim",
    async (cause) => {
      const failing = cause === "part" ? { 1: [misquote] } : { join: [refuse] };
      const { deps, asked } = openSplit(2, failing);
      deps.claimRetry.mockImplementation(async () => {
        deps.checkAccess.mockResolvedValue(denied);
        return true;
      });

      await runExplanation(ID, deps);

      expect(asked).toEqual(cause === "part" ? [1, 2] : [1, 2, JOIN]);
      expect(deps.releaseRetry).toHaveBeenCalledExactlyOnceWith(ID, RUN);
      expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
    },
  );

  it("sends nothing more once the reviewer lost access", async () => {
    const { deps, asked } = openSplit(3);
    deps.readConcurrency.mockResolvedValue(1);
    endAccess(deps, 2, deny);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1]);
    expect(deps.readFile).not.toHaveBeenCalled();
    expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
  });

  it.each([
    ["is lost", deny],
    ["cannot be checked", async () => Promise.reject(new Error("down"))],
  ])(
    "sends nothing more when a file is refused and access %s",
    async (_, after) => {
      const { deps, asked } = openSplit(3);
      deps.readConcurrency.mockResolvedValue(1);
      deps.readFile.mockResolvedValue({ ok: false, error: "refused" });
      endAccess(deps, 3, after);

      await runExplanation(ID, deps);

      expect(asked).toEqual([1]);
      expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
    },
  );

  it.each([
    ["refused twice", { ok: false, error: "refused" }, 4],
    ["missing", { ok: true, value: undefined }, 3],
  ] as const)(
    "sends nothing more when a file is %s and access is lost",
    async (_, file, checks) => {
      const { deps, asked } = openSplit(3);
      deps.readConcurrency.mockResolvedValue(1);
      deps.readFile.mockResolvedValue(file);
      endAccess(deps, checks, deny);

      await runExplanation(ID, deps);

      expect(asked).toEqual([1]);
      expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
    },
  );

  it("holds the other calls back as soon as one file is missing", async () => {
    const later: Reply = async () => {
      await sleep(30);
      return makeResponse();
    };
    const { deps, asked } = openSplit(3, { 2: [later] });
    deps.readConcurrency.mockResolvedValue(2);
    let isRemoved = false;
    deps.checkAccess.mockImplementation(async () =>
      isRemoved ? denied : granted,
    );
    const read = deps.readFile.getMockImplementation();
    expect.assert(read);
    const readAfter =
      (delayMs: number): typeof read =>
      async (...file) => {
        await sleep(delayMs);
        return read(...file);
      };
    // Part 2 has its files while part 1 still waits for its second one.
    deps.readFile
      .mockImplementationOnce(async () => {
        await sleep(60);
        isRemoved = true;
        return { ok: true, value: undefined };
      })
      .mockImplementationOnce(readAfter(60))
      .mockImplementationOnce(readAfter(400))
      .mockImplementation(readAfter(60));

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2]);
    expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
  });

  it("reads a refused file again before it drops a paid reply", async () => {
    const { deps, asked } = openSplit(3);
    deps.readFile.mockResolvedValueOnce({ ok: false, error: "bad-gateway" });

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, JOIN]);
    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(readSettled(deps)).toMatchObject({ failedParts: 0 });
  });

  it.each([
    ["is refused", refuse],
    ["gets no reply", async () => Promise.reject(new Error("reset"))],
  ])(
    "sends nothing more when a call %s and access is lost",
    async (_, fail) => {
      const { deps, asked } = openSplit(3, { 1: [fail] });
      deps.readConcurrency.mockResolvedValue(1);
      endAccess(deps, 2, deny);

      await runExplanation(ID, deps);

      expect(asked).toEqual([1]);
      expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
    },
  );

  it("holds the other calls back while access is checked after a failed one", async () => {
    const reading = Promise.withResolvers<void>();
    const { deps, asked } = openSplit(3, { 2: [refuse] });
    deps.readConcurrency.mockResolvedValue(2);
    const { readFile } = deps;
    const read = readFile.getMockImplementation();
    readFile.mockImplementation(async (...file) => {
      await reading.promise;
      return read ? read(...file) : { ok: true, value: undefined };
    });
    endAccess(deps, 4, async () => {
      reading.resolve();
      await sleep(100);
      return denied;
    });

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2]);
    expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
  });

  it("asks nothing more once access is lost before a retry", async () => {
    const { deps, asked } = openSplit(3, { 2: [misquote] });
    deps.readConcurrency.mockResolvedValue(1);
    endAccess(deps, 7, deny);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3]);
    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
  });

  it.each([
    ["validating", "answer"],
    ["claimRetry", "second-call"],
  ] as const)("reports the error %s threw", async (stage, step) => {
    const { deps } = openSplit(2, { 1: [misquote] });
    const error = new Error("connection terminated");
    deps[stage].mockRejectedValue(error);

    await runExplanation(ID, deps);

    expect(deps.reportError.mock.calls).toEqual([[ID, step, error]]);
  });

  it("reports an access check that threw and then passed", async () => {
    const { deps } = openSplit(2);
    const error = new Error("connection terminated");
    deps.checkAccess
      .mockResolvedValueOnce(granted)
      .mockRejectedValueOnce(error);

    await runExplanation(ID, deps);

    expect(deps.reportError.mock.calls).toEqual([[ID, "access-check", error]]);
    expect(readSettled(deps)).toHaveProperty("answer");
  });

  it("joins nothing once access is lost after the last part", async () => {
    const { deps, asked } = openSplit(2);
    deps.readConcurrency.mockResolvedValue(1);
    endAccess(deps, 5, deny);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2]);
    expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
  });

  it("asks once more about access GitHub gave no answer for", async () => {
    const { deps, asked } = openSplit(2);
    deps.checkAccess
      .mockResolvedValueOnce(granted)
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValueOnce({ ok: false, error: "bad-gateway" });

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, JOIN]);
    expect(readSettled(deps)).toHaveProperty("answer");
  });

  it.each([
    ["the call that joins the parts", 5, [1, 2]],
    ["the answer is stored", 6, [1, 2, JOIN]],
  ])(
    "ends early when access has no answer before %s",
    async (_, checks, calls) => {
      const { deps, asked } = openSplit(2);
      endAccess(deps, checks, () => new Promise(() => undefined));

      await runExplanation(ID, deps);

      expect(asked).toEqual(calls);
      expect(readSettled(deps)).toEqual({
        dispatch: "terminal",
        reason: "unavailable",
        usage: countUsage(calls.length),
      });
    },
  );

  it("keeps no answer when the run is stopped during the last check", async () => {
    const { deps } = openSplit(2);
    const run = new AbortController();
    endAccess(deps, 6, async () => {
      run.abort();
      return granted;
    });

    await runExplanation(ID, { ...deps, signal: run.signal });

    const settled = readSettled(deps);
    expect(settled).toMatchObject({ reason: "cancelled" });
    expect(settled).not.toHaveProperty("answer");
  });

  it("ends the calls still out when the run is stopped", async () => {
    const { deps, asked } = openSplit(3, { 1: [hang], 2: [hang] });
    const run = new AbortController();
    const running = runExplanation(ID, { ...deps, signal: run.signal });
    await expect.poll(() => asked).toEqual([1, 2]);
    run.abort();
    await running;

    expect(asked).toEqual([1, 2]);
    expect(readSettled(deps)).toMatchObject({ reason: "cancelled" });
  });
});

describe("the time an explanation in parts has", () => {
  it("does not wait past it for how many calls may go out", async () => {
    const { deps, asked } = openSplit(2, {}, 300);
    deps.readConcurrency.mockReturnValue(new Promise(() => undefined));

    await runExplanation(ID, deps);

    expect(asked).toEqual([]);
    expect(readSettled(deps)).toEqual({
      dispatch: "not-sent",
      reason: "timeout",
    });
  });

  it("wants no run counted that comes too late for its call", async () => {
    const { deps } = openSplit(2, { 1: [misquote] }, LATE.timeoutMs);
    const wanted: boolean[] = [];
    deps.claimRetry.mockImplementation(async (_id, _run, { isWanted }) => {
      wanted.push(isWanted());
      await sleep(LATE.waitMs);
      wanted.push(isWanted());
      return false;
    });

    await runExplanation(ID, deps);

    await expect.poll(() => wanted).toEqual([true, false]);
  });

  it("counts no run while another access check is still open", async () => {
    const { deps } = openSplit(2, { 1: [misquote], 2: [misquote] });
    const slow = Promise.withResolvers<typeof granted>();
    endAccess(deps, 6, async () => granted);
    deps.checkAccess.mockReturnValueOnce(slow.promise);

    const run = runExplanation(ID, deps);
    await sleep(100);
    expect(deps.claimRetry).not.toHaveBeenCalled();
    slow.resolve(granted);
    await run;

    expect(deps.claimRetry).toHaveBeenCalledTimes(2);
    expect(deps.releaseRetry).not.toHaveBeenCalled();
  });

  it("gives back a run counted too late for its call", async () => {
    const { deps, asked } = openSplit(2, { 1: [misquote] }, LATE.timeoutMs);
    deps.claimRetry.mockImplementation(async () => {
      await sleep(PARTS_OVER_MS);
      return true;
    });

    await runExplanation(ID, deps);

    expect(asked.filter((target) => target === 1)).toHaveLength(1);
    await expect.poll(() => deps.releaseRetry.mock.calls).toEqual([[ID, RUN]]);
  });

  it("reports a run that could not be given back", async () => {
    const { deps } = openSplit(2, { 1: [misquote] }, LATE.timeoutMs);
    const error = new Error("connection terminated");
    deps.releaseRetry.mockRejectedValue(error);
    deps.claimRetry.mockImplementation(async () => {
      await sleep(PARTS_OVER_MS);
      return true;
    });

    await runExplanation(ID, deps);

    await expect
      .poll(() => deps.reportError.mock.calls)
      .toEqual([[ID, "release-run", error]]);
  });

  it("does not wait for a run to be given back", async () => {
    const { deps, asked } = openSplit(3, { 1: [misquote] }, LATE.timeoutMs);
    deps.claimRetry.mockImplementation(async () => {
      await sleep(PARTS_OVER_MS);
      return true;
    });
    deps.releaseRetry.mockReturnValue(new Promise(() => undefined));

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, JOIN]);
    expect(readSettled(deps)).toHaveProperty("answer");
  });

  it("gives back a run whose count came in after the time was up", async () => {
    const { deps } = openSplit(2, { 1: [misquote] }, 300);
    deps.claimRetry.mockImplementation(async () => {
      await sleep(400);
      return true;
    });

    await runExplanation(ID, deps);
    await sleep(200);

    expect(deps.releaseRetry).toHaveBeenCalledExactlyOnceWith(ID, RUN);
  });

  it("does not wait past the time of the parts for a run to be counted", async () => {
    const { deps, asked } = openSplit(3, { 1: [misquote] }, LATE.timeoutMs);
    deps.claimRetry.mockReturnValue(new Promise(() => undefined));

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, 3, JOIN]);
    expect(readSettled(deps)).toHaveProperty("answer");
  });

  it("wants no run counted once it is stopped", async () => {
    const { deps } = openSplit(2, { 1: [misquote] });
    const run = new AbortController();
    const wanted: boolean[] = [];
    deps.claimRetry.mockImplementation(async (_id, _run, { isWanted }) => {
      run.abort();
      wanted.push(isWanted());
      return false;
    });

    await runExplanation(ID, { ...deps, signal: run.signal });

    expect(wanted).toEqual([false]);
  });
});

describe("the call that joins the parts", () => {
  const refuseJson: Reply = async () => makeResponse("Sorry.");

  it("is made once more when its reply cannot be used", async () => {
    const good: Reply = async () => answerJoin(2);
    const { deps, asked } = openSplit(2, { join: [refuseJson, good] });

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, JOIN, JOIN]);
    expect(deps.claimRetry).toHaveBeenCalledExactlyOnceWith(
      ID,
      RUN,
      expect.objectContaining({ cause: "join" }),
    );
    expect(readSettled(deps)).toMatchObject({
      usage: countUsage(4),
      answer: { headline: "All names change." },
    });
  });

  it.each([
    ["comes too late", () => sleep(LATE.waitMs, true), "timeout"],
    ["never comes", () => new Promise<boolean>(() => undefined), "no-json"],
  ])("is not made again when the run for it %s", async (_, claim, reason) => {
    const { timeoutMs } = LATE;
    const { deps, asked } = openSplit(2, { join: [refuseJson] }, timeoutMs);
    deps.claimRetry.mockImplementation(claim);

    await runExplanation(ID, deps);

    expect(asked).toEqual([1, 2, JOIN]);
    expect(readSettled(deps)).toMatchObject({ reason });
  });

  it("ends the explanation when it fails twice", async () => {
    const { deps } = openSplit(2, { join: [refuseJson] });

    await runExplanation(ID, deps);

    expect(deps.validating).not.toHaveBeenCalled();
    expect(readSettled(deps)).toEqual({
      dispatch: "terminal",
      reason: "no-json",
      usage: countUsage(4),
    });
  });
});

it("names what one call could not show", async () => {
  const deps = makeDeps();
  const icons = { title: "Icons", summary: "" };
  const unread = [{ groups: [icons], files: [] }];
  deps.reprepare.mockResolvedValue(makePrepared({ unread }));

  await runExplanation(ID, deps);

  expect(deps.fetch).toHaveBeenCalledOnce();
  expect(readSettled(deps)).toMatchObject({
    answer: { unexplained: ["Icons"] },
  });
});

it("checks access before sending a part again without reasoning", async () => {
  const { deps, asked } = openSplit(2, {
    1: [
      async () => {
        deps.checkAccess.mockResolvedValue(denied);
        return new Response("reasoning.effort", { status: 400 });
      },
    ],
  });
  deps.readConcurrency.mockResolvedValue(1);
  await runExplanation(ID, deps);
  expect(asked).toEqual([1]);
});

it.each([1, 2])(
  "uses verified entry %i when a failed part shares a group",
  async (entry) => {
    const reply = JSON.stringify({
      headline: "One point.",
      outcomes: [
        {
          title: "Point",
          explanation: "A verified point.",
          entry,
          first: { side: "new", start: 7, end: 7 },
        },
      ],
    });
    const { deps, split, packets } = openSplit(2, {
      1: [refuse],
      2: [async () => makeResponse(reply)],
    });
    const [failed, other] = packets;
    expect.assert(failed && other);
    const payments = {
      title: "Payments",
      summary: "",
      files: ["pay.ts", "2.ts"],
    };
    const email = { title: "Email", summary: "", files: ["2.ts"] };
    const changed = [
      { ...failed, covers: { files: ["pay.ts"], groups: [payments] } },
      { ...other, covers: { files: ["2.ts"], groups: [payments, email] } },
    ];
    deps.reprepare.mockResolvedValue(
      makePrepared({ inputs: split, packets: changed }),
    );
    await runExplanation(ID, deps);
    const settled = readSettled(deps);
    expect(settled).toMatchObject({
      answer: { shortened: ["pay.ts"] },
      failedParts: 1,
    });
    expect.assert(settled && "answer" in settled);
    expect(settled.answer.unexplained).toEqual(
      entry === 1 ? ["Email"] : ["Payments"],
    );
  },
);

it("names an unverified group even when its part succeeds", async () => {
  const { deps, packets, split } = openSplit(2);
  const [first, second] = packets;
  expect.assert(first && second);
  const extra = { title: "Billing", summary: "", files: ["other.ts"] };
  const covers = { ...first.covers, groups: [...first.covers.groups, extra] };
  const prepared = makePrepared({
    inputs: split,
    packets: [{ ...first, covers }, second],
  });
  deps.reprepare.mockResolvedValue(prepared);
  await runExplanation(ID, deps);
  const settled = readSettled(deps);
  expect(settled).toMatchObject({
    failedParts: 0,
    answer: { unexplained: ["Billing"] },
  });
  expect(settled).not.toHaveProperty("answer.shortened");
});

it.each(["reprepare", "checkAccess"] as const)(
  "stops waiting for %s at the deadline",
  async (step) => {
    const { deps } = openSplit(2);
    const pending = Promise.withResolvers<never>();
    deps[step].mockReturnValueOnce(pending.promise);
    const attempt = runExplanation(ID, { ...deps, deadline: Date.now() + 100 });
    const settled = await Promise.race([
      attempt.then(() => true),
      sleep(500, false),
    ]);
    expect(settled).toBe(true);
    expect(deps.stop).toHaveBeenCalledOnce();
    expect(deps.dispatch).not.toHaveBeenCalled();
  },
);

describe("an explanation in parts at the provider's rate limit", () => {
  const refuseForRate: Reply = async () =>
    Response.json({ error: { code: "rate_limit_exceeded" } }, { status: 429 });
  const answerPart: Reply = async () => makeResponse();

  function openGate(pauseMs: number) {
    const waits = { firstPauseMs: pauseMs, maxPauseMs: pauseMs, pollMs: 1 };
    const { logger } = captureLogger();
    const gate = createRateLimitGate(logger, { ...waits, giveUpMs: 5_000 });
    return (send: typeof fetch) => gateFetch(send, gate, "explanation");
  }

  it("sends a refused part again without counting another run", async () => {
    const { deps, asked } = openSplit(2, { 1: [refuseForRate, answerPart] });

    await runExplanation(ID, { ...deps, gate: openGate(5) });

    expect(asked.filter((target) => target === 1)).toHaveLength(2);
    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(readSettled(deps)).toMatchObject({
      failedParts: 0,
      usage: countUsage(3),
    });
  });

  it("checks access again before a refused part goes out again", async () => {
    const { deps, asked } = openSplit(2, {
      1: [
        async () => {
          deps.checkAccess.mockImplementation(deny);
          return refuseForRate();
        },
      ],
      2: [hang],
    });

    const sendTwice = (send: typeof fetch): typeof fetch =>
      async function sendAgain(input, init) {
        await send(input, init);
        return send(input, init);
      };

    await runExplanation(ID, { ...deps, gate: sendTwice });

    expect(asked.filter((target) => target === 1)).toHaveLength(1);
    expect(readSettled(deps)).not.toHaveProperty("answer");
  });

  it("checks access again when the wait for a turn was long", async () => {
    const { deps, asked } = openSplit(2, {}, 10_000);
    const hold = (send: typeof fetch): typeof fetch =>
      async function sendLate(input, init) {
        deps.checkAccess.mockImplementation(deny);
        await sleep(1_100);
        return send(input, init);
      };

    await runExplanation(ID, { ...deps, gate: hold });

    expect(asked).toEqual([]);
    expect(readSettled(deps)).not.toHaveProperty("answer");
  });

  it("does not report a part that never got its turn as sent", async () => {
    const { deps, asked } = openSplit(2, {}, 400);
    const holdForGood = (): typeof fetch => () => new Promise(() => undefined);

    await runExplanation(ID, { ...deps, gate: holdForGood });

    expect(asked).toEqual([]);
    expect(readSettled(deps)).toMatchObject({ dispatch: "not-sent" });
  });
});
