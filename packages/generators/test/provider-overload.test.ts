import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Providers } from "types/generator-config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { createGenerator } from "../src/config/registry";
import type { GenerateRequest, Generator } from "../src/contract/generator";
import { getRequestUrl } from "./helpers";

/**
 * Counts what reaches the wire for each kind of failure, through the registry
 * and the real SDKs. A refusal is sent again until the wait runs out; anything
 * the provider may have billed keeps the SDK's own three tries.
 */

const SDK_TRIES = 3;
/** Pauses of 2, 4, 8, 8, 8 and 8 seconds fit in the 40 the wait may take. */
const RESENDS = 6;
/** Longer than any wait here, the SDKs' own included. */
const ALL_WAITS_MS = 600_000;
const ONE_SECOND_MS = 1000;

const Schema = z.object({ ok: z.boolean() });
const ANSWER = '{"ok":true}';

type Turn = () => Response;

function answerStatus(
  status: number,
  headers: Record<string, string> = {},
): Turn {
  return () =>
    new Response(JSON.stringify({ error: { message: "stub failure" } }), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
}

function failConnection(code: string): Turn {
  return () => {
    const socketError = Object.assign(new Error(code), { code });
    throw new TypeError("fetch failed", { cause: socketError });
  };
}

function stubEventStream(events: readonly object[]): Response {
  const lines = events.map((event) => {
    const type = "type" in event ? `event: ${String(event.type)}\n` : "";
    return `${type}data: ${JSON.stringify(event)}\n\n`;
  });
  return new Response(lines.join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}

const MESSAGE_START = {
  type: "message_start",
  message: {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "m",
    content: [],
    stop_reason: null,
    usage: { input_tokens: 1, output_tokens: 0 },
  },
};

const ANTHROPIC_ANSWER = [
  MESSAGE_START,
  {
    type: "content_block_start",
    index: 0,
    content_block: { type: "text", text: "" },
  },
  {
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: ANSWER },
  },
  { type: "content_block_stop", index: 0 },
  {
    type: "message_delta",
    delta: { stop_reason: "end_turn" },
    usage: { output_tokens: 1 },
  },
  { type: "message_stop" },
];

const CHAT_START = {
  choices: [{ index: 0, delta: { content: "" }, finish_reason: null }],
};
const CHAT_ANSWER = [
  { choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] },
  { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
];

const OVERLOADED_ERROR = {
  type: "error",
  error: { type: "overloaded_error", message: "Overloaded" },
};

interface ProviderCase {
  readonly config: { provider: string; model: string };
  readonly answer: Turn;
  /** The stream opens, then ends in the provider's error. */
  readonly cutStream: Turn;
}

const PROVIDER_CASES: readonly ProviderCase[] = [
  {
    config: { provider: Providers.ANTHROPIC, model: "claude-opus-5-5" },
    answer: () => stubEventStream(ANTHROPIC_ANSWER),
    cutStream: () => stubEventStream([MESSAGE_START, OVERLOADED_ERROR]),
  },
  {
    config: { provider: Providers.OPENAI, model: "gpt-test" },
    answer: () => stubEventStream(CHAT_ANSWER),
    cutStream: () => stubEventStream([CHAT_START, OVERLOADED_ERROR]),
  },
  {
    config: { provider: Providers.OPENROUTER, model: "acme/test" },
    answer: () => stubEventStream(CHAT_ANSWER),
    cutStream: () => stubEventStream([CHAT_START, OVERLOADED_ERROR]),
  },
];

function answerModelCheck(): Response {
  const model = {
    id: "acme/test",
    supported_parameters: ["structured_outputs", "reasoning"],
  };
  return Response.json({ id: "gpt-test", data: [model] });
}

let failureDir: string;

beforeEach(() => {
  failureDir = mkdtempSync(join(tmpdir(), "provider-overload-"));
  vi.useFakeTimers();
  // No jitter, so every pause is its full length.
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  rmSync(failureDir, { recursive: true, force: true });
});

interface Wire {
  /** When each generation request was sent, in milliseconds from the first. */
  readonly sentAt: number[];
}

/** Plays `turns` in order, the last one for good; a model check is always answered. */
function stubWire(turns: readonly Turn[]): Wire {
  const sentAt: number[] = [];
  let firstAt: number | undefined;
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    if (getRequestUrl(input).includes("/models")) {
      return answerModelCheck();
    }
    firstAt ??= Date.now();
    const turn = turns[Math.min(sentAt.length, turns.length - 1)];
    sentAt.push(Date.now() - firstAt);
    if (turn === undefined) {
      throw new Error("the test scripted no turn");
    }
    return turn();
  });
  return { sentAt };
}

async function buildGenerator({ config }: ProviderCase): Promise<Generator> {
  const built = await createGenerator(config, {
    env: {},
    failureDir,
    apiKey: { value: "test-key", rejectedAdvice: "save a new key" },
  });
  if (!built.ok) {
    throw new Error(built.error.issues.join("; "));
  }
  return built.value;
}

function makeRequest(signal?: AbortSignal): GenerateRequest<typeof Schema> {
  const request: GenerateRequest<typeof Schema> = {
    schema: Schema,
    system: "sys",
    user: "usr",
    effort: "high",
    label: "probe",
  };
  if (signal) {
    request.signal = signal;
  }
  return request;
}

/** The settled generation once every wait has passed. */
async function runToTheEnd(
  provider: ProviderCase,
): Promise<PromiseSettledResult<z.infer<typeof Schema>>> {
  const generator = await buildGenerator(provider);
  const settled = Promise.allSettled([generator.generate(makeRequest())]);
  await vi.advanceTimersByTimeAsync(ALL_WAITS_MS);
  const [result] = await settled;
  return result;
}

describe.each(PROVIDER_CASES)(
  "a failing provider, $config.provider",
  (provider) => {
    it.each([
      ["a 529", answerStatus(529)],
      ["a 503", answerStatus(503)],
      ["a refused connection", failConnection("ECONNREFUSED")],
    ])(
      "is sent again after %s until the wait runs out",
      async (_name, turn) => {
        const wire = stubWire([turn]);

        const result = await runToTheEnd(provider);

        expect(result.status).toBe("rejected");
        expect(wire.sentAt).toHaveLength(SDK_TRIES + RESENDS);
      },
    );

    it.each([
      ["a 429", answerStatus(429)],
      ["a 500", answerStatus(500)],
      ["a 504", answerStatus(504)],
      ["a request timeout", failConnection("Request timed out")],
      ["a dropped connection", failConnection("ECONNRESET")],
    ])("keeps the SDK's own tries for %s", async (_name, turn) => {
      const wire = stubWire([turn]);

      const result = await runToTheEnd(provider);

      expect(result.status).toBe("rejected");
      expect(wire.sentAt).toHaveLength(SDK_TRIES);
    });

    it("never sends a stream again that failed after it started", async () => {
      const wire = stubWire([provider.cutStream]);

      const result = await runToTheEnd(provider);

      expect(result.status).toBe("rejected");
      expect(wire.sentAt).toHaveLength(1);
    });

    it("gives a timeout no more tries when refusals came between", async () => {
      const timeout = failConnection("Request timed out");
      const wire = stubWire([timeout, timeout, answerStatus(529), timeout]);

      const result = await runToTheEnd(provider);

      expect(result.status).toBe("rejected");
      // Three timeouts, as many as with no refusal, and the refusal itself.
      expect(wire.sentAt).toHaveLength(SDK_TRIES + 1);
    });

    it("answers once the overload is over", async () => {
      const refusal = answerStatus(529);
      const refusals = Array.from({ length: SDK_TRIES + 3 }, () => refusal);
      const wire = stubWire([...refusals, provider.answer]);

      const result = await runToTheEnd(provider);

      expect(result).toEqual({ status: "fulfilled", value: { ok: true } });
      expect(wire.sentAt).toHaveLength(refusals.length + 1);
    });

    it("never sends sooner than the provider asks", async () => {
      const refusal = answerStatus(529, { "retry-after": "15" });
      const wire = stubWire([refusal]);

      await runToTheEnd(provider);

      const gaps = wire.sentAt.slice(1).map((at, index) => {
        return at - (wire.sentAt[index] ?? 0);
      });
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(15 * ONE_SECOND_MS);
      expect(wire.sentAt).toHaveLength(SDK_TRIES + 2);
    });

    it("gives up at once on a refusal that says not to retry", async () => {
      const wire = stubWire([answerStatus(529, { "x-should-retry": "false" })]);

      await runToTheEnd(provider);

      expect(wire.sentAt).toHaveLength(1);
    });

    it.each([
      ["between two sends", {}, 5 * ONE_SECOND_MS],
      ["while the SDK sleeps", { "retry-after": "30" }, ONE_SECOND_MS],
    ])("stops at once when cancelled %s", async (_name, headers, cancelAt) => {
      const wire = stubWire([answerStatus(529, headers)]);
      const generator = await buildGenerator(provider);
      const cancel = new AbortController();
      const settled = vi.fn();
      const generation = generator.generate(makeRequest(cancel.signal));
      void generation.then(settled, settled);
      await vi.advanceTimersByTimeAsync(cancelAt);
      const sentBefore = wire.sentAt.length;

      cancel.abort();
      await vi.advanceTimersByTimeAsync(1);

      expect(settled).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(ALL_WAITS_MS);
      expect(wire.sentAt).toHaveLength(sentBefore);
    });
  },
);

describe("a call a person waits on", () => {
  it.each([Providers.OPENAI, Providers.OPENROUTER])(
    "keeps the SDK's own tries at the %s startup check",
    async (name) => {
      const provider = PROVIDER_CASES.find(
        ({ config }) => config.provider === name,
      );
      let checks = 0;
      vi.stubGlobal("fetch", async () => {
        checks += 1;
        return answerStatus(503)();
      });

      const built = createGenerator(provider?.config, {
        env: {},
        failureDir,
        apiKey: { value: "test-key", rejectedAdvice: "save a new key" },
      });
      await vi.advanceTimersByTimeAsync(ALL_WAITS_MS);

      expect((await built).ok).toBe(false);
      expect(checks).toBe(SDK_TRIES);
    },
  );
});
