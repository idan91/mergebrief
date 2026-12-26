// The gate over a provider that allows some streams at once, its waits shrunk
// to milliseconds. What is pinned is counts: who got through, how many calls
// the provider was sent, and which error a call that gave up carries.
import { setTimeout as sleep } from "node:timers/promises";
import {
  GeneratorError,
  GeneratorErrorKinds,
  type GenerateRequest,
  type Generator,
  type GeneratorErrorKind,
} from "generators";
import { GenerationFailureCodes } from "types/generations";
import { Efforts } from "types/generator-config";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import {
  createRateLimitGate,
  createRateLimitGates,
  gateCheck,
  gateFetch,
  gateGenerator,
  type RateLimitWaits,
} from "../src/rate-limit-gate";
import { classifyFailure } from "../src/task/failure";
import { captureLogger, makeRateLimitError } from "./generate/helpers";

const WAITS: RateLimitWaits = {
  firstPauseMs: 4,
  maxPauseMs: 16,
  giveUpMs: 2_000,
  pollMs: 1,
};
const IMPATIENT: RateLimitWaits = { ...WAITS, giveUpMs: 60 };
const LONG_PAUSE: RateLimitWaits = { ...WAITS, firstPauseMs: 300 };
const FORGETFUL: RateLimitWaits = { ...WAITS, giveUpMs: 100 };
const CALL_MS = 10;
const SLOTS = 8;
const STREAMS = 4;
const REFUSE_ALL = 0;
const OUTPUT_SCHEMA = z.object({ label: z.string() });

interface StubProvider extends Generator {
  readonly sent: string[];
  refused: number;
  mostOpen: number;
  /** How many calls it serves at once; the rest are refused for their rate. */
  streams: number;
  /** Runs before a call answers; a test holds or fails one here. */
  onCall?: (label: string) => Promise<void>;
}

function stubProvider(streams: number): StubProvider {
  let open = 0;
  const provider: StubProvider = {
    sent: [],
    refused: 0,
    mostOpen: 0,
    streams,
    async generate(req) {
      provider.sent.push(req.label);
      if (open >= provider.streams) {
        provider.refused += 1;
        throw makeRateLimitError();
      }
      open += 1;
      provider.mostOpen = Math.max(provider.mostOpen, open);
      try {
        await provider.onCall?.(req.label);
        await sleep(CALL_MS);
        return req.schema.parse({ label: req.label });
      } finally {
        open -= 1;
      }
    },
    origin: (effort) => ({ provider: "stub", model: "stub-model", effort }),
  };
  return provider;
}

function makeRequest(
  label: string,
  signal: AbortSignal = new AbortController().signal,
): GenerateRequest<typeof OUTPUT_SCHEMA> {
  return {
    schema: OUTPUT_SCHEMA,
    system: "",
    user: "",
    effort: Efforts.LOW,
    label,
    signal,
  };
}

function listLabels(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `call-${index}`);
}

function openGate(provider: Generator, waits = WAITS) {
  const { logger, readLines } = captureLogger();
  const gate = gateGenerator(provider, createRateLimitGate(logger, waits));
  return { gate, readLines };
}

function sendAll(gate: Generator, labels: readonly string[]) {
  return Promise.allSettled(
    labels.map((label) => gate.generate(makeRequest(label))),
  );
}

function countPassed(settled: readonly PromiseSettledResult<unknown>[]) {
  return settled.filter(({ status }) => status === "fulfilled").length;
}

describe("createRateLimitGate", () => {
  it("sends every call straight through while none is refused", async () => {
    const provider = stubProvider(SLOTS);
    const { gate, readLines } = openGate(provider);

    const settled = await sendAll(gate, listLabels(SLOTS));

    expect(countPassed(settled)).toBe(SLOTS);
    expect(provider.mostOpen).toBe(SLOTS);
    expect(readLines()).toEqual([]);
  });

  it("gets every call through a provider that serves half of them at once", async () => {
    const provider = stubProvider(STREAMS);
    const { gate, readLines } = openGate(provider);
    const labels = listLabels(SLOTS * 3);

    const settled = await sendAll(gate, labels);

    expect(countPassed(settled)).toBe(labels.length);
    expect(provider.mostOpen).toBe(STREAMS);
    expect(provider.refused).toBeLessThan(labels.length * 2);
    expect(readLines()[0]).toMatchObject({
      level: "warn",
      msg: expect.stringContaining("rate limit was hit"),
      pauseMs: WAITS.firstPauseMs,
    });
  });

  it("opens up again once the provider serves more", async () => {
    const provider = stubProvider(1);
    const { gate } = openGate(provider);
    await sendAll(gate, listLabels(STREAMS));
    provider.streams = SLOTS;
    provider.mostOpen = 0;

    await sendAll(gate, listLabels(SLOTS * STREAMS));

    expect(provider.mostOpen).toBeGreaterThan(STREAMS);
  });

  it("gives up on a limit that never clears, for every waiting call", async () => {
    const provider = stubProvider(REFUSE_ALL);
    const { gate } = openGate(provider, IMPATIENT);

    const settled = await sendAll(gate, listLabels(SLOTS));

    for (const result of settled) {
      expect(result.status).toBe("rejected");
      const reason: unknown =
        result.status === "rejected" ? result.reason : undefined;
      expect(classifyFailure(reason)).toEqual({
        code: GenerationFailureCodes.PROVIDER_RATE_LIMIT,
      });
    }
    // The next attempts of the same jobs do not each ask the provider again.
    provider.sent.length = 0;
    await sendAll(gate, listLabels(SLOTS));
    expect(provider.sent.length).toBeLessThan(SLOTS);
  });

  it("gives up on one call the provider always refuses while others pass", async () => {
    const provider = stubProvider(SLOTS);
    const refuseHuge: Generator = {
      origin: provider.origin,
      generate: async (req) => {
        if (req.label === "huge") {
          throw makeRateLimitError();
        }
        return provider.generate(req);
      },
    };
    const { gate } = openGate(refuseHuge, IMPATIENT);
    const huge = { isRefusedForGood: false };
    const refused = gate
      .generate(makeRequest("huge"))
      .catch((error: unknown) => {
        huge.isRefusedForGood = true;
        return error;
      });

    let passed = 0;
    while (!huge.isRefusedForGood) {
      await gate.generate(makeRequest("small"));
      passed += 1;
    }

    expect(classifyFailure(await refused)).toEqual({
      code: GenerationFailureCodes.PROVIDER_RATE_LIMIT,
    });
    expect(passed).toBeGreaterThan(1);
  });

  it.each<[string, GeneratorErrorKind, number]>([
    ["a spent limit", GeneratorErrorKinds.PROVIDER_SPEND_LIMIT, 429],
    ["an outage", GeneratorErrorKinds.PROVIDER_TRANSIENT, 503],
    ["a refused key", GeneratorErrorKinds.AUTH, 401],
  ])("throws %s at once, sent one time", async (_name, kind, status) => {
    const provider = stubProvider(1);
    const failure = new GeneratorError(kind, "refused", {
      cause: Object.assign(new Error("refused"), { status }),
    });
    provider.onCall = () => Promise.reject(failure);
    const { gate } = openGate(provider);

    await expect(gate.generate(makeRequest("brief"))).rejects.toBe(failure);

    expect(provider.sent).toEqual(["brief"]);
  });

  it("lets a waiting call go on its abort and serves the ones behind it", async () => {
    const provider = stubProvider(REFUSE_ALL);
    const { gate } = openGate(provider);
    const superseded = new AbortController();
    const reason = new Error("head advanced");
    const first = gate.generate(makeRequest("first", superseded.signal));
    const second = gate.generate(makeRequest("second"));
    await vi.waitFor(() => expect(provider.refused).toBeGreaterThan(1));

    superseded.abort(reason);
    await expect(first).rejects.toBe(reason);
    const sentBefore = provider.sent.filter((label) => label === "first");
    provider.streams = 1;

    await expect(second).resolves.toEqual({ label: "second" });
    expect(provider.sent.filter((label) => label === "first")).toEqual(
      sentBefore,
    );
  });

  it("settles on an abort the call itself is deaf to", async () => {
    const provider = stubProvider(1);
    const asleep = Promise.withResolvers<void>();
    provider.onCall = () => asleep.promise;
    const { gate } = openGate(provider);
    const shutdown = new AbortController();
    const reason = new Error("shutting down");
    const call = gate.generate(makeRequest("brief", shutdown.signal));

    shutdown.abort(reason);

    await expect(call).rejects.toBe(reason);
    asleep.resolve();
  });

  it("keeps one provider's limit from slowing another", async () => {
    const limited = openGate(stubProvider(REFUSE_ALL), IMPATIENT);
    const provider = stubProvider(SLOTS);
    const free = openGate(provider);
    const waiting = sendAll(limited.gate, listLabels(SLOTS));

    const settled = await sendAll(free.gate, listLabels(SLOTS));

    expect(countPassed(settled)).toBe(SLOTS);
    expect(provider.mostOpen).toBe(SLOTS);
    expect(free.readLines()).toEqual([]);
    expect(countPassed(await waiting)).toBe(0);
  });

  it("forgets a limit once no call was refused for a while", async () => {
    const provider = stubProvider(1);
    const { gate } = openGate(provider, FORGETFUL);
    await sendAll(gate, listLabels(2));
    provider.streams = SLOTS;
    provider.refused = 0;
    provider.mostOpen = 0;
    await sleep(FORGETFUL.giveUpMs);

    await sendAll(gate, listLabels(SLOTS));

    expect(provider.mostOpen).toBe(SLOTS);
    expect(provider.refused).toBe(0);
  });
});

describe("gateFetch", () => {
  const url = "https://api.anthropic.com/v1/messages";

  function refuse(error: object = { type: "rate_limit_error" }) {
    return Response.json({ error }, { status: 429 });
  }

  function openFetch(waits = WAITS) {
    const gates = createRateLimitGates(captureLogger().logger, waits);
    const fetch = vi.fn<typeof globalThis.fetch>();
    const gated = gateFetch(fetch, gates.forCalls("7", "m1"), "explanation 1");
    return { gates, fetch, gated };
  }

  it("sends a refused request again and hands on its answer", async () => {
    const { fetch, gated } = openFetch();
    fetch.mockResolvedValueOnce(refuse());
    fetch.mockResolvedValueOnce(Response.json({ id: "answer" }));

    const response = await gated(url, { method: "POST", body: "packet" });

    expect(await response.json()).toEqual({ id: "answer" });
    const sent = { method: "POST", body: "packet" };
    expect(fetch.mock.calls).toEqual([
      [url, sent],
      [url, sent],
    ]);
  });

  it("answers with the refusal once the gate gives up", async () => {
    const { fetch, gated } = openFetch(IMPATIENT);
    fetch.mockImplementation(async () => refuse());

    expect((await gated(url)).status).toBe(429);
  });

  it("hands a spent limit on at once", async () => {
    const { fetch, gated } = openFetch();
    fetch.mockResolvedValue(refuse({ code: "insufficient_quota" }));

    expect((await gated(url)).status).toBe(429);

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops waiting on the request's own abort", async () => {
    const { fetch, gated } = openFetch();
    fetch.mockImplementation(async () => refuse());
    const stop = new AbortController();
    const reason = new Error("time is up");
    const waiting = gated(url, { signal: stop.signal });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

    stop.abort(reason);

    await expect(waiting).rejects.toBe(reason);
  });

  it("holds an explanation back while the briefs of its Connection wait", async () => {
    const { gates, fetch, gated } = openFetch(LONG_PAUSE);
    fetch.mockImplementation(async () => Response.json({}));
    const provider = stubProvider(REFUSE_ALL);
    const brief = gateGenerator(provider, gates.forCalls("7", "m1"));
    const waiting = brief.generate(makeRequest("brief"));
    await vi.waitFor(() => expect(provider.refused).toBe(1));

    const explained = gated(url);
    const others = [
      gates.forCounts("7", "m1"),
      gates.forCalls("7", "m2"),
      gates.forCalls("8", "m1"),
    ];
    await Promise.all(
      others.map((gate) => gateFetch(fetch, gate, "other")(url)),
    );

    expect(fetch).toHaveBeenCalledTimes(others.length);
    provider.streams = 1;
    await Promise.all([waiting, explained]);
    expect(fetch).toHaveBeenCalledTimes(others.length + 1);
  });
});

describe("gateCheck", () => {
  function openCheck(answers: readonly number[], waits = WAITS) {
    const gates = createRateLimitGates(captureLogger().logger, waits);
    const statuses = [...answers];
    const fetch = vi.fn(
      async () => new Response("{}", { status: statuses.shift() ?? 429 }),
    );
    const check = vi.fn(
      async (send: typeof globalThis.fetch) =>
        (await send("https://api.anthropic.com/count")).status === 200,
    );
    const gate = gates.forCounts("7", "m1");
    return { gate, call: { label: "count", fetch, check } };
  }

  it("starts the check again after each refusal", async () => {
    const { gate, call } = openCheck([429, 429, 200]);

    expect(await gateCheck(gate, call)).toBe(true);

    expect(call.check).toHaveBeenCalledTimes(3);
  });

  it("hands on an answer that is no refusal for the rate", async () => {
    const { gate, call } = openCheck([400]);

    expect(await gateCheck(gate, call)).toBe(false);

    expect(call.check).toHaveBeenCalledTimes(1);
  });

  it("fails the check once the gate gives up", async () => {
    const { gate, call } = openCheck([], IMPATIENT);

    expect(await gateCheck(gate, call)).toBe(false);
  });

  it("fails the check when its signal aborts during the wait", async () => {
    const { gate, call } = openCheck([], LONG_PAUSE);
    const stop = new AbortController();
    const waiting = gateCheck(gate, { ...call, signal: stop.signal });
    await vi.waitFor(() => expect(call.fetch).toHaveBeenCalled());

    stop.abort();

    expect(await waiting).toBe(false);
  });
});
