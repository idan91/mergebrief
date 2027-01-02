import { ExplanationInputChecks } from "generators/explanation";
import { expect, it, vi } from "vitest";
import { checkInputs } from "../../src/task/explanation-consumer/check-inputs";
import { createRateLimitGate } from "../../src/rate-limit-gate";
import { captureLogger } from "../generate/helpers";
import { connection } from "../explanation-run/helpers";

const count = { maxInputTokens: 100, maxOutputTokens: 10, timeoutMs: 1_000 };
const gate = createRateLimitGate(captureLogger().logger);
const gated = { gate, label: "count", reportError: vi.fn() };
const packets = ["first", "second", "third", "fourth"];

async function answerCount(): Promise<Response> {
  const counted = { object: "response.input_tokens", input_tokens: 7 };
  return Response.json(counted);
}

it("counts every request within the time they share", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(answerCount);
  const limits = {
    ...gated,
    atOnce: 1,
    maxMs: 5_000,
    canCount: async () => true,
  };
  const checked = await checkInputs(
    packets,
    count,
    { connection, fetch },
    limits,
  );
  expect(checked).toBe(ExplanationInputChecks.FITS);
  expect(fetch).toHaveBeenCalledTimes(packets.length);
});

it("stops counting once the shared time is up", async () => {
  const hang = () => new Promise<Response>(() => undefined);
  const fetch = vi.fn<typeof globalThis.fetch>(hang);
  fetch.mockImplementationOnce(answerCount);
  const limits = {
    ...gated,
    atOnce: 1,
    maxMs: 300,
    canCount: async () => true,
  };
  const checked = await checkInputs(
    packets,
    { ...count, timeoutMs: 5_000 },
    { connection, fetch },
    limits,
  );
  expect(checked).toBe(ExplanationInputChecks.UNCOUNTED);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("stops before sending another part for counting when access ends", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(answerCount);
  const canCount = async () => fetch.mock.calls.length === 0;
  const limits = { ...gated, atOnce: 1, maxMs: 5_000, canCount };
  const checked = await checkInputs(
    packets,
    count,
    { connection, fetch },
    limits,
  );
  expect(checked).toBe(ExplanationInputChecks.UNCOUNTED);
  expect(fetch).toHaveBeenCalledOnce();
});

it("reports the error that kept a request from being counted", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(answerCount);
  const error = new Error("connection terminated");
  const canCount = () => Promise.reject(error);
  const reportError = vi.fn();
  const limits = { ...gated, atOnce: 1, maxMs: 5_000, canCount, reportError };
  const checked = await checkInputs(
    packets,
    count,
    { connection, fetch },
    limits,
  );
  expect(checked).toBe(ExplanationInputChecks.UNCOUNTED);
  expect(reportError.mock.calls).toEqual([[error]]);
});

it("aborts an in-flight count when a parallel count loses access", async () => {
  const started = Promise.withResolvers<void>();
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    started.resolve();
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => reject(new Error("aborted")),
        { once: true },
      );
    });
  });
  const canCount = vi
    .fn(async () => {
      await started.promise;
      return false;
    })
    .mockResolvedValueOnce(true);
  const checked = await checkInputs(
    packets,
    count,
    { connection, fetch },
    { ...gated, atOnce: 2, maxMs: 5_000, canCount },
  );
  expect(checked).toBe(ExplanationInputChecks.UNCOUNTED);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
});

it("holds back a count whose authorization finishes after cancellation", async () => {
  const stopped = new AbortController();
  const fetch = vi.fn<typeof globalThis.fetch>(answerCount);
  const canCount = async () => {
    stopped.abort();
    return true;
  };
  const checked = await checkInputs(
    packets,
    { ...count, signal: stopped.signal },
    { connection, fetch },
    { ...gated, atOnce: 1, maxMs: 5_000, canCount },
  );
  expect(checked).toBe(ExplanationInputChecks.UNCOUNTED);
  expect(fetch).not.toHaveBeenCalled();
});

it("allows the provider its own time after a slow access check", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(answerCount);
  const canCount = async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return true;
  };
  const checked = await checkInputs(
    ["first"],
    { ...count, timeoutMs: 100 },
    { connection, fetch },
    { ...gated, atOnce: 1, maxMs: 2000, canCount },
  );
  expect(checked).toBe(ExplanationInputChecks.FITS);
  expect(fetch).toHaveBeenCalledOnce();
});

it("counts a request again once the provider's rate limit clears", async () => {
  const waits = { firstPauseMs: 5, maxPauseMs: 5, giveUpMs: 2_000, pollMs: 1 };
  const patient = createRateLimitGate(captureLogger().logger, waits);
  const fetch = vi.fn<typeof globalThis.fetch>(answerCount);
  fetch.mockResolvedValueOnce(new Response("{}", { status: 429 }));
  const canCount = vi.fn(async () => true);
  const checked = await checkInputs(
    ["first"],
    count,
    { connection, fetch },
    { ...gated, gate: patient, atOnce: 1, maxMs: 5_000, canCount },
  );
  expect(checked).toBe(ExplanationInputChecks.FITS);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(canCount).toHaveBeenCalledTimes(2);
});
