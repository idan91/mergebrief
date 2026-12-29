// An explanation whose Connection is at its provider's rate limit, over the
// real gate: what it waits counts neither against its own time nor as a call.
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { createRateLimitGate, gateFetch } from "../../src/rate-limit-gate";
import { runExplanation } from "../../src/task/explanation-run";
import { captureLogger, makeRateLimitError } from "../generate/helpers";
import {
  ANSWER,
  ID,
  RUN,
  inputs,
  makeDeps,
  makePrepared,
  makeResponse,
  packet,
} from "./helpers";

const TIMEOUT_MS = 500;
const GIVE_UP_MS = 5_000;
/** Longer than any wait a test lets pass. */
const HELD_MS = 4_000;
const TITLE_ENTRY = 1;
/** An answer without the change the title names. */
const MISSED_TITLE = renderMissedTitle();
/** Time enough for two calls and a wait the access check follows. */
const ROOMY_MS = 10_000;
/** Long enough for a request to count as held back. */
const LONG_WAIT_MS = 1_100;
const NO_EFFORT = "Unsupported parameter: 'reasoning.effort'";

function renderMissedTitle(): string {
  const reply = JSON.parse(ANSWER);
  const outcomes = [{ ...reply.outcomes[0], entry: TITLE_ENTRY + 1 }];
  return JSON.stringify({ ...reply, outcomes });
}

function denyAccess({ checkAccess }: ReturnType<typeof makeDeps>) {
  checkAccess.mockResolvedValue({ ok: false, error: "revoked" });
}

function holdForAWhile(send: typeof fetch, onHold: () => void): typeof fetch {
  return async (input, init) => {
    onHold();
    await sleep(LONG_WAIT_MS);
    return send(input, init);
  };
}

function openGate(firstPauseMs: number) {
  const waits = { firstPauseMs, maxPauseMs: firstPauseMs, pollMs: 1 };
  const { logger } = captureLogger();
  return createRateLimitGate(logger, { ...waits, giveUpMs: GIVE_UP_MS });
}

/** A gate another call of the Connection was just refused at, shut for `pauseMs`. */
async function holdGate(pauseMs: number) {
  const gate = openGate(pauseMs);
  const stop = new AbortController();
  const refused = Promise.withResolvers<void>();
  const other = gate.run({
    label: "brief",
    signal: stop.signal,
    async send() {
      refused.resolve();
      throw makeRateLimitError();
    },
  });
  const left = other.catch(() => undefined);
  await refused.promise;
  await sleep(1);
  stop.abort();
  await left;
  return gate;
}

function makeGatedDeps(
  gate: ReturnType<typeof openGate>,
  titleChanges: number[] = [],
) {
  const deps = makeDeps();
  const bounded = { ...inputs, timeoutMs: TIMEOUT_MS };
  deps.readQueued.mockResolvedValue(bounded);
  deps.reprepare.mockResolvedValue(
    makePrepared({
      inputs: bounded,
      packets: [{ ...packet, titleChanges }],
    }),
  );
  const gated = {
    ...deps,
    gate: (send: typeof fetch) => gateFetch(send, gate, "explanation"),
  };
  return { deps, gated };
}

function refuseForRate() {
  const error = { code: "rate_limit_exceeded" };
  return Response.json({ error }, { status: 429 });
}

describe("an explanation at the provider's rate limit", () => {
  it("ends refused, not uncertain, when every request was refused", async () => {
    const { deps, gated } = makeGatedDeps(openGate(5));
    deps.fetch.mockImplementation(async () => refuseForRate());

    await runExplanation(ID, gated);

    expect(deps.fetch.mock.calls.length).toBeGreaterThan(1);
    expect(deps.settle.mock.calls).toEqual([
      [ID, RUN, { dispatch: "terminal", reason: "http" }],
    ]);
  });

  it("ends not sent when the gate never lets it through", async () => {
    const { deps, gated } = makeGatedDeps(await holdGate(HELD_MS));

    await runExplanation(ID, gated);

    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.settle.mock.calls).toEqual([
      [ID, RUN, { dispatch: "not-sent", reason: "http" }],
    ]);
  });

  it("has its whole time for the answer once it is let through", async () => {
    const { deps, gated } = makeGatedDeps(await holdGate(TIMEOUT_MS * 0.7));
    deps.fetch.mockImplementation(async () => {
      await sleep(TIMEOUT_MS * 0.7);
      return makeResponse();
    });

    await runExplanation(ID, gated);

    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(deps.settle.mock.calls[0]?.[2]).toHaveProperty("answer");
  });

  it("is not sent once its run leaves too little time for an answer", async () => {
    const heldMs = TIMEOUT_MS * 0.8;
    const { deps, gated } = makeGatedDeps(await holdGate(heldMs));
    const limits = {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      deadline: Date.now() + TIMEOUT_MS,
    };

    await runExplanation(ID, { ...gated, ...limits });

    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.settle.mock.calls).toEqual([
      [ID, RUN, { dispatch: "not-sent", reason: "http" }],
    ]);
  });

  it.each([
    ["before it was sent", 0, "not-sent"],
    ["after a refusal", 1, "terminal"],
  ])(
    "ends without a charge when its run stops %s",
    async (_, sent, dispatch) => {
      const gate = sent ? openGate(HELD_MS) : await holdGate(HELD_MS);
      const { deps, gated } = makeGatedDeps(gate);
      deps.fetch.mockImplementation(async () => refuseForRate());
      const signal = AbortSignal.timeout(TIMEOUT_MS / 4);

      await runExplanation(ID, { ...gated, signal });

      expect(deps.fetch).toHaveBeenCalledTimes(sent);
      expect(deps.settle.mock.calls).toEqual([
        [ID, RUN, { dispatch, reason: "cancelled" }],
      ]);
    },
  );

  it("still asks again for the title's change after a long wait", async () => {
    const gate = await holdGate(TIMEOUT_MS * 0.8);
    const { deps, gated } = makeGatedDeps(gate, [TITLE_ENTRY]);
    deps.fetch.mockImplementation(async () => makeResponse(MISSED_TITLE));

    await runExplanation(ID, gated);

    expect(deps.fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps the first answer when the title's call is never let through", async () => {
    const { deps, gated } = makeGatedDeps(openGate(HELD_MS), [TITLE_ENTRY]);
    deps.fetch.mockImplementation(async () => refuseForRate());
    deps.fetch.mockResolvedValueOnce(makeResponse(MISSED_TITLE));

    await runExplanation(ID, gated);

    expect(deps.fetch).toHaveBeenCalledTimes(2);
    expect(deps.settle.mock.calls[0]?.[2]).toHaveProperty("answer");
  });

  it("gives back the run counted for a title's call that was never sent", async () => {
    const { deps, gated } = makeGatedDeps(openGate(5), [TITLE_ENTRY]);
    deps.fetch.mockImplementation(async () => makeResponse(MISSED_TITLE));
    const hold = (send: typeof fetch): typeof fetch =>
      async function holdSecond(input, init) {
        return deps.fetch.mock.calls.length
          ? new Promise(() => undefined)
          : send(input, init);
      };

    await runExplanation(ID, { ...gated, gate: hold });

    expect(deps.claimRetry).toHaveBeenCalledOnce();
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(deps.releaseRetry).toHaveBeenCalledExactlyOnceWith(ID, RUN);
    expect(deps.settle.mock.calls[0]?.[2]).toHaveProperty("answer");
  });

  it("is not sent once access ended during a long wait", async () => {
    const { deps, gated } = makeGatedDeps(openGate(5));
    deps.readQueued.mockResolvedValue(inputs);
    deps.reprepare.mockResolvedValue(makePrepared());

    await runExplanation(ID, {
      ...gated,
      gate: (send) => holdForAWhile(send, () => denyAccess(deps)),
    });

    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.settle.mock.calls).toEqual([
      [ID, RUN, { dispatch: "not-sent", reason: "unavailable" }],
    ]);
  });

  it.each([
    ["access ended", { ok: false, error: "revoked" }],
    ["the pull request moved on", { ok: true, value: { current: false } }],
  ] as const)(
    "does not ask again for the title once %s during a long wait",
    async (_, access) => {
      const timed = { ...inputs, timeoutMs: ROOMY_MS };
      const { deps, gated } = makeGatedDeps(openGate(5));
      deps.readQueued.mockResolvedValue(timed);
      const titled = { ...packet, titleChanges: [TITLE_ENTRY] };
      deps.reprepare.mockResolvedValue(
        makePrepared({ inputs: timed, packets: [titled] }),
      );
      deps.fetch.mockImplementation(async () => makeResponse(MISSED_TITLE));
      const endAccess = () => deps.checkAccess.mockResolvedValue(access);
      const gate = (send: typeof fetch): typeof fetch =>
        async function holdSecond(input, init) {
          const held = holdForAWhile(send, endAccess);
          return deps.fetch.mock.calls.length
            ? held(input, init)
            : send(input, init);
        };

      await runExplanation(ID, { ...gated, gate });

      expect(deps.fetch).toHaveBeenCalledOnce();
      expect(deps.releaseRetry).toHaveBeenCalledOnce();
    },
  );

  it("stays uncertain when a sent call runs out of time", async () => {
    const { deps, gated } = makeGatedDeps(openGate(5));
    deps.fetch.mockResolvedValueOnce(refuseForRate());
    deps.fetch.mockReturnValue(new Promise(() => undefined));

    await runExplanation(ID, gated);

    expect(deps.settle.mock.calls).toEqual([
      [ID, RUN, { dispatch: "uncertain", reason: "timeout" }],
    ]);
  });

  it("does not ask for a refused effort again after a refusal for the rate", async () => {
    const { deps, gated } = makeGatedDeps(openGate(5));
    const error = { message: NO_EFFORT };
    deps.fetch.mockResolvedValueOnce(Response.json({ error }, { status: 400 }));
    deps.fetch.mockResolvedValueOnce(refuseForRate());

    await runExplanation(ID, gated);

    const efforts = deps.fetch.mock.calls.map(
      ([, { body }]) => JSON.parse(body).reasoning?.effort,
    );
    expect(efforts).toEqual([inputs.route.effort, undefined, undefined]);
  });
});
