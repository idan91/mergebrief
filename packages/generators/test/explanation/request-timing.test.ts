import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  sendExplanationAttempt,
} from "../../src/explanation";

const TIMEOUT_MS = 1_000;
const request = {
  packet: "Instructions",
  maxInputTokens: 500,
  maxOutputTokens: 200,
  timeoutMs: TIMEOUT_MS,
};
const connection = {
  verified: true,
  host: "https://api.openai.com",
  apiKey: "synthetic-key",
};

function holdRequests(heldMs: number) {
  return (send: typeof fetch): typeof fetch =>
    async (input, init) => {
      await new Promise((resolve) => setTimeout(resolve, heldMs));
      return send(input, init);
    };
}

function stubTransport(heldMs: number) {
  return {
    connection,
    fetch: vi.fn<typeof fetch>(() => new Promise(() => undefined)),
    gate: holdRequests(heldMs),
    isOutputSafe: () => true,
  };
}

function openAttempt(heldMs: number, limits: object = {}) {
  const transport = stubTransport(heldMs);
  const onSend = vi.fn(() => Date.now());
  const startedAt = Date.now();
  const attempt = { ...request, ...limits, onSend };
  const ended = sendExplanationAttempt(attempt, transport).then((result) => ({
    result,
    tookMs: Date.now() - startedAt,
  }));
  return { transport, onSend, ended };
}

const { NOT_SENT, UNCERTAIN, TERMINAL } = ExplanationDispatches;
const { HTTP, TIMEOUT } = ExplanationFailureReasons;

describe("the time limits of an explanation's requests", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("start the answer's limit when the request is sent", async () => {
    const { onSend, ended } = openAttempt(900);
    await vi.runAllTimersAsync();

    expect(await ended).toEqual({
      result: { ok: false, error: { reason: TIMEOUT, dispatch: UNCERTAIN } },
      tookMs: 900 + TIMEOUT_MS,
    });
    expect(onSend).toHaveBeenCalledOnce();
  });

  it("end the answer with the window", async () => {
    const window = { endsAt: Date.now() + 1_500, minMs: 400 };
    const { ended } = openAttempt(900, { window });
    await vi.runAllTimersAsync();

    expect(await ended).toEqual({
      result: { ok: false, error: { reason: TIMEOUT, dispatch: UNCERTAIN } },
      tookMs: 1_500,
    });
  });

  it.each([
    ["the time limit", undefined, TIMEOUT_MS],
    ["the last moment the window leaves enough time", 1_200, 800],
  ])("end the wait at %s", async (_, leftMs, tookMs) => {
    const window = leftMs && { endsAt: Date.now() + leftMs, minMs: 400 };
    const limits = window ? { window } : {};
    const { transport, ended } = openAttempt(5_000, limits);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);

    expect(await ended).toEqual({
      result: { ok: false, error: { reason: HTTP, dispatch: NOT_SENT } },
      tookMs,
    });
    expect(transport.fetch).not.toHaveBeenCalled();
  });

  it("send nothing when the window leaves too little time from the start", async () => {
    const window = { endsAt: Date.now() + 300, minMs: 400 };
    const { transport, ended } = openAttempt(0, { window });

    expect((await ended).result).toEqual({
      ok: false,
      error: { reason: TIMEOUT, dispatch: NOT_SENT },
    });
    expect(transport.fetch).not.toHaveBeenCalled();
  });

  it("count the wait after a refusal as waiting", async () => {
    const transport = stubTransport(0);
    transport.fetch.mockResolvedValue(new Response(null, { status: 429 }));
    const hold = holdRequests(600);
    const sendTwice = (send: typeof fetch): typeof fetch =>
      async function sendAgain(input, init) {
        await send(input, init);
        await hold(send)(input, init);
        return hold(send)(input, init);
      };
    const sent = sendExplanationAttempt(request, {
      ...transport,
      gate: sendTwice,
    });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);

    expect(await sent).toEqual({
      ok: false,
      error: { reason: HTTP, dispatch: TERMINAL },
    });
    expect(transport.fetch).toHaveBeenCalledTimes(2);
  });
});
