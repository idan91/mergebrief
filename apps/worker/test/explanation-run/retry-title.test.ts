import { once } from "node:events";
import { askForTitle, EXPLANATION_PROMPT } from "brief-core/explanation-answer";
import { EXPLANATION_INPUT_TOKENS } from "brief-core/explanation-policy";
import {
  estimateExplanationTokens,
  renderExplanationBody,
} from "generators/explanation-body";
import { sendExplanationSubscription } from "generators/explanation-subscription";
import { Providers } from "types/generator-config";
import { describe, expect, it, vi } from "vitest";
import { runExplanation } from "../../src/task/explanation-run";
import {
  ANSWER,
  ID,
  RUN,
  inputs,
  makeDeps,
  makePrepared,
  makeResponse,
  packet,
  usage,
} from "./helpers";

vi.mock(import("generators/explanation-subscription"));

const TITLE_ENTRY = 1;
const titled = { ...packet, titleChanges: [TITLE_ENTRY] };
/** Share of the time one explanation has that its run still allows. */
const RUN_TIME_LEFT = 0.75;
const DOUBLED = { inputTokens: 80, outputTokens: 40, reasoningTokens: 10 };

/** The usual answer, its first outcome explaining change group `entry`. */
function makeAnswer(entry: number, headline: string): string {
  const reply = JSON.parse(ANSWER);
  const outcomes = [{ ...reply.outcomes[0], entry }];
  return JSON.stringify({ ...reply, headline, outcomes });
}

/** The same answer, its first outcome pointing at a header row. */
function makeUnverified(text: string): string {
  const reply = JSON.parse(text);
  const [outcome] = reply.outcomes;
  const first = { ...outcome.first, start: 2, end: 2 };
  const outcomes = [{ ...outcome, title: "Unproven", first, related: [] }];
  return JSON.stringify({ ...reply, outcomes });
}
const MISSED = makeAnswer(2, "First answer.");
const COVERED = makeAnswer(TITLE_ENTRY, "Second answer.");

function makeTitledDeps(...replies: string[]) {
  const deps = makeDeps();
  deps.reprepare.mockResolvedValue(makePrepared({ packets: [titled] }));
  for (const reply of replies) {
    deps.fetch.mockImplementationOnce(async () => makeResponse(reply));
  }
  return deps;
}

function measureTokens(text: string): number {
  const { maxOutputTokens, route } = inputs;
  const body = renderExplanationBody(text, maxOutputTokens, route);
  return estimateExplanationTokens(body);
}

/** Tokens the line that asks for the title's change adds to the request. */
const ADDED_TOKENS =
  measureTokens(askForTitle(packet.packet, EXPLANATION_PROMPT, [TITLE_ENTRY])) -
  measureTokens(packet.packet);

/** Leaves `room` tokens under the input limit once the first request is sized. */
function leaveRoom(deps: ReturnType<typeof makeDeps>, room: number) {
  const inputTokens = EXPLANATION_INPUT_TOKENS - room;
  const sized = { ...inputs, inputTokens };
  deps.readQueued.mockResolvedValue(sized);
  deps.reprepare.mockResolvedValue(
    makePrepared({ inputs: sized, packets: [{ ...titled, inputTokens }] }),
  );
}

function readSettled(deps: ReturnType<typeof makeDeps>) {
  expect(deps.settle).toHaveBeenCalledOnce();
  return deps.settle.mock.calls[0]?.[2];
}

describe("an answer that leaves out what the title names", () => {
  it("is asked for once more, and the better one is stored", async () => {
    const deps = makeTitledDeps(MISSED, COVERED);

    await runExplanation(ID, deps);

    expect(deps.claimRetry).toHaveBeenCalledExactlyOnceWith(
      ID,
      RUN,
      expect.objectContaining({ cause: "title" }),
    );
    expect(deps.fetch).toHaveBeenCalledTimes(2);
    const { input } = JSON.parse(deps.fetch.mock.calls[1]?.[1].body);
    const added = input.length - packet.packet.length;
    const at = EXPLANATION_PROMPT.length;
    expect(input.slice(at, at + added)).toContain("Changes entry 1");
    expect(input.slice(at + added)).toBe(packet.packet.slice(at));
    expect(readSettled(deps)).toMatchObject({
      dispatch: "terminal",
      usage: DOUBLED,
      answer: { headline: "Second answer." },
    });
  });

  it("is kept when the second leaves it out too", async () => {
    const deps = makeTitledDeps(MISSED, makeAnswer(3, "Second answer."));

    await runExplanation(ID, deps);

    expect(deps.fetch).toHaveBeenCalledTimes(2);
    expect(readSettled(deps)).toMatchObject({
      usage: DOUBLED,
      answer: { headline: "First answer." },
    });
  });

  it("is kept when no passage of the second can be verified", async () => {
    const deps = makeTitledDeps(MISSED, makeUnverified(COVERED));

    await runExplanation(ID, deps);

    expect(deps.fetch).toHaveBeenCalledTimes(2);
    expect(deps.keepRejected).not.toHaveBeenCalled();
    expect(readSettled(deps)).toMatchObject({
      dispatch: "terminal",
      usage: DOUBLED,
      answer: { headline: "First answer." },
    });
  });

  it("is kept when the second's title change cannot be verified", async () => {
    const { outcomes } = JSON.parse(makeUnverified(COVERED));
    const other = JSON.parse(makeAnswer(3, "Second answer."));
    other.outcomes.push(...outcomes);
    const deps = makeTitledDeps(MISSED, JSON.stringify(other));

    await runExplanation(ID, deps);

    expect(readSettled(deps)).toMatchObject({
      answer: { headline: "First answer." },
    });
  });

  it("is refused with its own reply when neither can be verified", async () => {
    const first = makeUnverified(MISSED);
    const deps = makeTitledDeps(first, makeUnverified(COVERED));

    await runExplanation(ID, deps);

    expect(deps.keepRejected).toHaveBeenCalledExactlyOnceWith(
      ID,
      expect.objectContaining({ raw: first }),
    );
    expect(readSettled(deps)).not.toHaveProperty("answer");
  });

  it("is kept when the second call fails, its cost unknown", async () => {
    const deps = makeTitledDeps(MISSED);
    deps.fetch.mockRejectedValueOnce(new Error("synthetic-api-key"));

    await runExplanation(ID, deps);

    const settled = readSettled(deps);
    expect(settled).toMatchObject({ answer: { headline: "First answer." } });
    expect(settled).not.toHaveProperty("usage");
  });

  it("is asked for once more when the second fits exactly", async () => {
    const deps = makeTitledDeps(MISSED, COVERED);
    leaveRoom(deps, ADDED_TOKENS);

    await runExplanation(ID, deps);

    expect(deps.claimRetry).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({
      answer: { headline: "Second answer." },
    });
  });

  it("is asked for once more on a CLI plan", async () => {
    const deps = makeTitledDeps();
    const { connectionId: _, ...rest } = inputs;
    const route = { ...inputs.route, provider: Providers.CLAUDE_CODE };
    const planned = { ...rest, route };
    deps.readQueued.mockResolvedValue(planned);
    deps.reprepare.mockResolvedValue(
      makePrepared({ inputs: planned, packets: [titled] }),
    );
    const config = { provider: Providers.CLAUDE_CODE };
    const openSubscription = async () => ({ secrets: [], env: {}, config });
    vi.mocked(sendExplanationSubscription)
      .mockResolvedValueOnce({ ok: true, value: { text: MISSED, usage } })
      .mockResolvedValueOnce({ ok: true, value: { text: COVERED, usage } });

    await runExplanation(ID, { ...deps, openSubscription });

    expect(deps.claimRetry).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({
      answer: { headline: "Second answer." },
    });
  });

  it("is kept, and no run counted, with no room for the second", async () => {
    const deps = makeTitledDeps(MISSED, COVERED);
    leaveRoom(deps, ADDED_TOKENS - 1);

    await runExplanation(ID, deps);

    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({
      usage,
      answer: { headline: "First answer." },
    });
  });

  it("is kept at the daily cap", async () => {
    const deps = makeTitledDeps(MISSED);
    deps.claimRetry.mockResolvedValue(false);

    await runExplanation(ID, deps);

    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({
      usage,
      answer: { headline: "First answer." },
    });
  });

  it("is not asked for again when a file was too large to read", async () => {
    const deps = makeTitledDeps(MISSED, COVERED);
    const split = { ...inputs, parts: 1 };
    deps.readQueued.mockResolvedValue(split);
    deps.reprepare.mockResolvedValue(
      makePrepared({ inputs: split, packets: [titled], isSplit: true }),
    );

    await runExplanation(ID, deps);

    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({
      answer: { headline: "First answer." },
    });
  });

  it("is not asked for again after a push", async () => {
    const deps = makeTitledDeps(MISSED);
    deps.checkAccess
      .mockResolvedValueOnce({ ok: true, value: { current: true } })
      .mockResolvedValue({ ok: true, value: { current: false } });

    await runExplanation(ID, deps);

    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({ historical: true });
  });

  it("is not asked for again with little time left", async () => {
    const deps = makeTitledDeps();
    const bounded = { ...inputs, timeoutMs: 400 };
    deps.readQueued.mockResolvedValue(bounded);
    deps.reprepare.mockResolvedValue(
      makePrepared({ inputs: bounded, packets: [titled] }),
    );
    deps.fetch.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return makeResponse(MISSED);
    });

    await runExplanation(ID, deps);

    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(deps.fetch).toHaveBeenCalledOnce();
  });

  it("is kept when the run stops before the second comes back", async () => {
    const deps = makeTitledDeps(MISSED);
    deps.fetch.mockImplementationOnce((_url, { signal }) =>
      once(signal, "abort").then(() => {
        throw new Error("aborted");
      }),
    );
    const limitMs = inputs.timeoutMs * RUN_TIME_LEFT;
    const limits = {
      signal: AbortSignal.timeout(limitMs),
      deadline: Date.now() + limitMs,
    };

    await runExplanation(ID, { ...deps, ...limits });

    expect(deps.fetch).toHaveBeenCalledTimes(2);
    expect(readSettled(deps)).toMatchObject({
      answer: { headline: "First answer." },
    });
  });
});

describe("an answer whose title change quotes code that is not there", () => {
  const other = JSON.parse(MISSED);
  const dropped = JSON.parse(makeUnverified(COVERED)).outcomes;
  const partial = JSON.stringify({
    ...other,
    outcomes: [...other.outcomes, ...dropped],
  });

  it.each([
    ["beside a good point", partial],
    ["alone", makeUnverified(COVERED)],
  ])("is asked for once more when it stands %s", async (_name, first) => {
    const deps = makeTitledDeps(first, COVERED);

    await runExplanation(ID, deps);

    expect(deps.fetch).toHaveBeenCalledTimes(2);
    expect(readSettled(deps)).toMatchObject({
      usage: DOUBLED,
      answer: { headline: "Second answer." },
    });
  });

  it("is kept without that point when the second does no better", async () => {
    const deps = makeTitledDeps(partial, makeUnverified(COVERED));

    await runExplanation(ID, deps);

    expect(readSettled(deps)).toMatchObject({
      answer: { headline: "First answer.", omitted: 1 },
    });
  });

  it("is not asked for again when its files cannot be read", async () => {
    const deps = makeTitledDeps(partial);
    deps.readFile.mockResolvedValue({ ok: false, error: "offline" });

    await runExplanation(ID, deps);

    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({ reason: "unavailable" });
  });

  it("reads no file once access is gone", async () => {
    const deps = makeTitledDeps(partial);
    deps.checkAccess
      .mockResolvedValueOnce({ ok: true, value: { current: true } })
      .mockResolvedValue({ ok: false, error: "revoked" });

    await runExplanation(ID, deps);

    expect(deps.readFile).not.toHaveBeenCalled();
    expect(deps.fetch).toHaveBeenCalledOnce();
  });
});

it("asks and reads once when an answer explains what the title names", async () => {
  const deps = makeTitledDeps(COVERED);

  await runExplanation(ID, deps);

  expect(deps.fetch).toHaveBeenCalledOnce();
  expect(deps.claimRetry).not.toHaveBeenCalled();
  expect(deps.readFile).toHaveBeenCalledOnce();
});

it("reports a run that could not be given back for an unsent call", async () => {
  const deps = makeTitledDeps(MISSED);
  const error = new Error("connection terminated");
  deps.releaseRetry.mockRejectedValue(error);
  let calls = 0;
  const gate = (send: typeof fetch): typeof fetch => {
    calls += 1;
    return calls === 1 ? send : () => Promise.reject(new Error("gate closed"));
  };

  await runExplanation(ID, { ...deps, gate });

  expect(deps.releaseRetry).toHaveBeenCalledExactlyOnceWith(ID, RUN);
  expect(deps.reportError.mock.calls).toEqual([[ID, "release-run", error]]);
});

it("reports an access check that threw before the second call went again", async () => {
  const deps = makeTitledDeps(MISSED, COVERED);
  const error = new Error("connection terminated");
  let calls = 0;
  const gate =
    (send: typeof fetch): typeof fetch =>
    async (address, init) => {
      calls += 1;
      const response = await send(address, init);
      if (calls === 1) {
        return response;
      }
      deps.checkAccess.mockRejectedValueOnce(error);
      return send(address, init);
    };

  await runExplanation(ID, { ...deps, gate });

  expect(deps.fetch).toHaveBeenCalledTimes(2);
  expect(deps.reportError.mock.calls).toEqual([[ID, "access-check", error]]);
  expect(readSettled(deps)).toHaveProperty("answer");
});

it("reports the error that kept a second call from being counted", async () => {
  const deps = makeTitledDeps(MISSED);
  const error = new Error("connection terminated");
  deps.claimRetry.mockRejectedValue(error);

  await runExplanation(ID, deps);

  expect(deps.reportError.mock.calls).toEqual([[ID, "second-call", error]]);
});
