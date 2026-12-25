import { COMBINED_PROMPT } from "brief-core/combined-answer";
import { describe, expect, it } from "vitest";
import { runCombinedExplanation } from "../../src/task/combined-explanation";
import {
  ANSWER,
  ID,
  RUN,
  inputs,
  makeDeps,
  makeResponse,
  packet,
  usage,
} from "./helpers";

const TITLE_ENTRY = 1;
const titled = { ...packet, titleChanges: [TITLE_ENTRY] };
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
  deps.reprepare.mockResolvedValue({
    ok: true,
    value: { inputs, packet: titled },
  });
  for (const reply of replies) {
    deps.fetch.mockImplementationOnce(async () => makeResponse(reply));
  }
  return deps;
}

function readSettled(deps: ReturnType<typeof makeDeps>) {
  expect(deps.settle).toHaveBeenCalledOnce();
  return deps.settle.mock.calls[0]?.[2];
}

describe("an answer that leaves out what the title names", () => {
  it("is asked for once more, and the better one is stored", async () => {
    const deps = makeTitledDeps(MISSED, COVERED);

    await runCombinedExplanation(ID, deps);

    expect(deps.claimRetry.mock.calls).toEqual([[ID, RUN]]);
    expect(deps.fetch).toHaveBeenCalledTimes(2);
    const { input } = JSON.parse(deps.fetch.mock.calls[1]?.[1].body);
    const added = input.length - packet.packet.length;
    const at = COMBINED_PROMPT.length;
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

    await runCombinedExplanation(ID, deps);

    expect(deps.fetch).toHaveBeenCalledTimes(2);
    expect(readSettled(deps)).toMatchObject({
      usage: DOUBLED,
      answer: { headline: "First answer." },
    });
  });

  it("is kept when no passage of the second can be verified", async () => {
    const deps = makeTitledDeps(MISSED, makeUnverified(COVERED));

    await runCombinedExplanation(ID, deps);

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

    await runCombinedExplanation(ID, deps);

    expect(readSettled(deps)).toMatchObject({
      answer: { headline: "First answer." },
    });
  });

  it("is refused with its own reply when neither can be verified", async () => {
    const first = makeUnverified(MISSED);
    const deps = makeTitledDeps(first, makeUnverified(COVERED));

    await runCombinedExplanation(ID, deps);

    expect(deps.keepRejected).toHaveBeenCalledExactlyOnceWith(
      ID,
      expect.objectContaining({ raw: first }),
    );
    expect(readSettled(deps)).not.toHaveProperty("answer");
  });

  it("is kept when the second call fails, its cost unknown", async () => {
    const deps = makeTitledDeps(MISSED);
    deps.fetch.mockRejectedValueOnce(new Error("synthetic-api-key"));

    await runCombinedExplanation(ID, deps);

    const settled = readSettled(deps);
    expect(settled).toMatchObject({ answer: { headline: "First answer." } });
    expect(settled).not.toHaveProperty("usage");
  });

  it("is kept at the daily cap", async () => {
    const deps = makeTitledDeps(MISSED);
    deps.claimRetry.mockResolvedValue(false);

    await runCombinedExplanation(ID, deps);

    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({
      usage,
      answer: { headline: "First answer." },
    });
  });

  it("is not asked for again after a push", async () => {
    const deps = makeTitledDeps(MISSED);
    deps.checkAccess
      .mockResolvedValueOnce({ ok: true, value: { current: true } })
      .mockResolvedValue({ ok: true, value: { current: false } });

    await runCombinedExplanation(ID, deps);

    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(readSettled(deps)).toMatchObject({ historical: true });
  });

  it("is not asked for again with little time left", async () => {
    const deps = makeTitledDeps();
    const bounded = { ...inputs, timeoutMs: 400 };
    deps.readQueued.mockResolvedValue(bounded);
    deps.reprepare.mockResolvedValue({
      ok: true,
      value: { inputs: bounded, packet: titled },
    });
    deps.fetch.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return makeResponse(MISSED);
    });

    await runCombinedExplanation(ID, deps);

    expect(deps.claimRetry).not.toHaveBeenCalled();
    expect(deps.fetch).toHaveBeenCalledOnce();
  });
});

it("asks once when an answer explains what the title names", async () => {
  const deps = makeTitledDeps(COVERED);

  await runCombinedExplanation(ID, deps);

  expect(deps.fetch).toHaveBeenCalledOnce();
  expect(deps.claimRetry).not.toHaveBeenCalled();
});
