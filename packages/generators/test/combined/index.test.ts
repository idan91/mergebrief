import { expect, it, vi } from "vitest";
import { renderCombinedBody } from "../../src/combined/body";
import {
  sendCombinedAttempt,
  CombinedFailureReasons,
  CombinedDispatches,
  type CombinedUsage,
} from "../../src/combined";

const packet = 'Instructions\n"change"\n1 +é\r\n';
const maxOutputTokens = 200;

it("quotes the whole packet with fixed framing and an inclusive cap", () => {
  const body = renderCombinedBody(packet, maxOutputTokens);
  expect(JSON.parse(body)).toEqual({
    model: "gpt-6.3-astra",
    reasoning: { effort: "medium" },
    input: packet,
    max_output_tokens: 200,
    truncation: "disabled",
    store: false,
    tools: [],
    tool_choice: "none",
    stream: false,
  });
});

const request = { packet, inputTokens: 500, maxOutputTokens, timeoutMs: 1_000 };
const connection = {
  verified: true,
  host: "https://api.openai.com",
  apiKey: "synthetic-key",
};
const answer = "The refund is pending.\n";
const message = {
  type: "message",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text: answer }],
};
const response = {
  status: "completed",
  model: "gpt-6.3-astra",
  reasoning: { effort: "medium" },
  output: [{ type: "reasoning" }, message],
  usage: {
    input_tokens: 500,
    output_tokens: 200,
    output_tokens_details: { reasoning_tokens: 150 },
  },
};
const usage: CombinedUsage = {
  inputTokens: 500,
  outputTokens: 200,
  reasoningTokens: 150,
};

function stubTransport(body: unknown = response) {
  return {
    connection,
    fetch: vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)),
    isOutputSafe: vi.fn(() => true),
  };
}

it("posts the quoted bytes once and reports inclusive usage", async () => {
  const deps = stubTransport();
  const result = await sendCombinedAttempt(request, deps);
  expect(deps.fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.openai.com/v1/responses",
    {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer synthetic-key",
      },
      body: renderCombinedBody(packet, maxOutputTokens),
      signal: expect.any(AbortSignal),
    },
  );
  expect(deps.isOutputSafe).toHaveBeenCalledExactlyOnceWith(answer);
  expect(result).toEqual({ ok: true, value: { text: answer, usage } });
});

it.each([
  { inputTokens: 0 },
  { maxOutputTokens: -1 },
  { timeoutMs: 0.5 },
  { inputTokens: Number.MAX_SAFE_INTEGER + 1 },
  { maxOutputTokens: NaN },
  { timeoutMs: Infinity },
  { timeoutMs: 2 ** 31 },
  { packet: "  " },
  { packet: "\ud800" },
])("refuses unusable packet or limits before dispatch %#", async (override) => {
  const deps = stubTransport();
  const result = await sendCombinedAttempt({ ...request, ...override }, deps);
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(result).toEqual({
    ok: false,
    error: { reason: "invalid-request", dispatch: "not-sent" },
  });
});

it.each([
  { verified: false },
  { apiKey: undefined as unknown as string },
  { host: "https://gateway.invalid" },
  { apiKey: "" },
  { apiKey: "x\r\ny" },
])(
  "requires the verified OpenAI Connection before dispatch %#",
  async (override) => {
    const deps = stubTransport();
    deps.connection = { ...connection, ...override };
    const result = await sendCombinedAttempt(request, deps);
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: false,
      error: { reason: "unavailable", dispatch: "not-sent" },
    });
  },
);

it("distinguishes cancellation before sending from a lost reply", async () => {
  const deps = stubTransport();
  const signal = AbortSignal.abort("private reason");
  const result = await sendCombinedAttempt({ ...request, signal }, deps);
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(result).toEqual({
    ok: false,
    error: { reason: "cancelled", dispatch: "not-sent" },
  });
});

it("keeps a transport exception uncertain without exposing its cause", async () => {
  const deps = stubTransport();
  deps.fetch.mockRejectedValue(new Error(connection.apiKey));
  const result = await sendCombinedAttempt(request, deps);
  expect(deps.fetch).toHaveBeenCalledTimes(1);
  expect(result).toEqual({
    ok: false,
    error: { reason: "transport", dispatch: "uncertain" },
  });
});

it("aborts at the deadline even if fetch ignores the signal", async () => {
  vi.useFakeTimers();
  try {
    const deps = stubTransport();
    deps.fetch.mockReturnValue(new Promise(() => {}));
    const pending = sendCombinedAttempt(request, deps);
    await vi.advanceTimersByTimeAsync(request.timeoutMs);
    const result = await pending;
    expect(deps.fetch).toHaveBeenCalledTimes(1);
    expect(deps.fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(result).toEqual({
      ok: false,
      error: { reason: "timeout", dispatch: "uncertain" },
    });
  } finally {
    vi.useRealTimers();
  }
});

it.each([CombinedFailureReasons.TIMEOUT, CombinedFailureReasons.CANCELLED])(
  "stops a stalled body on %s",
  async (reason) => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const cancel = vi.fn();
      const stream = new ReadableStream({ cancel });
      const deps = stubTransport();
      deps.fetch.mockResolvedValue(new Response(stream));
      const pending = sendCombinedAttempt(
        { ...request, signal: controller.signal },
        deps,
      );
      await vi.advanceTimersByTimeAsync(1);
      if (reason === "cancelled") {
        controller.abort("private reason");
      } else {
        await vi.advanceTimersByTimeAsync(request.timeoutMs);
      }
      expect(await pending).toEqual({
        ok: false,
        error: { reason, dispatch: CombinedDispatches.UNCERTAIN },
      });
      expect(cancel).toHaveBeenCalledOnce();
      expect(deps.fetch).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  },
);

it("stops reading as soon as streamed bytes cross one MiB", async () => {
  const deps = stubTransport();
  const cancel = vi.fn();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1_048_576));
      controller.enqueue(new Uint8Array(1));
    },
    cancel,
  });
  deps.fetch.mockResolvedValue(new Response(stream));
  const result = await sendCombinedAttempt(request, deps);
  expect(result).toEqual({
    ok: false,
    error: { reason: "response-too-large", dispatch: "uncertain" },
  });
  expect(cancel).toHaveBeenCalledOnce();
});

it.each([302, 401, 408, 429, 503])(
  "never accepts or retries HTTP %i",
  async (status) => {
    const deps = stubTransport();
    deps.fetch.mockResolvedValue(Response.json(response, { status }));
    const result = await sendCombinedAttempt(request, deps);
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(result).toEqual({
      ok: false,
      error: {
        reason: "http",
        dispatch: status === 401 || status === 429 ? "terminal" : "uncertain",
      },
    });
  },
);

it("keeps unreported usage unknown and accepts a single final message", async () => {
  const deps = stubTransport({ ...response, output: [message], usage: null });
  expect(await sendCombinedAttempt(request, deps)).toStrictEqual({
    ok: true,
    value: { text: answer },
  });
});

it.each([
  { input_tokens: 501, output_tokens: 200 },
  { input_tokens: 500, output_tokens: 201 },
])("withholds an answer past either quoted limit %#", async (counts) => {
  const deps = stubTransport({ ...response, usage: counts });
  expect(await sendCombinedAttempt(request, deps)).toStrictEqual({
    ok: false,
    error: {
      reason: "limit-exceeded",
      dispatch: "terminal",
      usage: {
        inputTokens: counts.input_tokens,
        outputTokens: counts.output_tokens,
      },
    },
  });
});

it.each([
  { input_tokens: -1 },
  { output_tokens: 1.5 },
  { total_tokens: 701 },
  { output_tokens_details: { reasoning_tokens: 201 } },
])("rejects inconsistent usage %#", async (override) => {
  const deps = stubTransport({
    ...response,
    usage: { ...response.usage, ...override },
  });
  expect(await sendCombinedAttempt(request, deps)).toEqual({
    ok: false,
    error: { reason: "invalid-response", dispatch: "terminal" },
  });
});

it.each([
  { status: "incomplete" },
  { status: "failed", error: { message: "private" } },
  { incomplete_details: { reason: "max_output_tokens" } },
  { error: { message: "private" } },
  { model: "other" },
  { reasoning: { effort: "high" } },
  { output: [message, message] },
  { output: [{ type: "function_call" }, message] },
  { output: [{ ...message, phase: "commentary" }] },
  { output: [{ ...message, status: "incomplete" }] },
  {
    output: [
      { ...message, content: [{ type: "refusal", refusal: "private" }] },
    ],
  },
  { output: [{ ...message, content: [{ type: "output_text", text: "  " }] }] },
  {
    output: [
      { ...message, content: [{ type: "output_text", text: "\ud800" }] },
    ],
  },
])(
  "withholds unusable final output and preserves usage %#",
  async (override) => {
    const deps = stubTransport({ ...response, ...override });
    expect(await sendCombinedAttempt(request, deps)).toEqual({
      ok: false,
      error: { reason: "invalid-response", dispatch: "terminal", usage },
    });
    expect(deps.fetch).toHaveBeenCalledOnce();
  },
);

it.each(["in_progress", "queued", "unknown"])(
  "keeps %s dispatch uncertain",
  async (status) => {
    const deps = stubTransport({ ...response, status });
    expect(await sendCombinedAttempt(request, deps)).toEqual({
      ok: false,
      error: { reason: "invalid-response", dispatch: "uncertain", usage },
    });
  },
);

it.each(["{", new Uint8Array([255])])(
  "rejects malformed response bytes %#",
  async (body) => {
    const deps = stubTransport();
    deps.fetch.mockResolvedValue(new Response(body));
    expect(await sendCombinedAttempt(request, deps)).toEqual({
      ok: false,
      error: { reason: "invalid-response", dispatch: "uncertain" },
    });
  },
);

it.each(["secret", "guard failure", "key echo"])(
  "withholds output on %s",
  async (kind) => {
    const text = kind === "key echo" ? connection.apiKey : answer;
    const content = [{ type: "output_text", text }];
    const deps = stubTransport({
      ...response,
      output: [{ ...message, content }],
    });
    deps.isOutputSafe.mockImplementation(() => {
      if (kind === "guard failure") {
        throw new Error("sensitive details");
      }
      return kind === "key echo";
    });
    const result = await sendCombinedAttempt(request, deps);
    expect(result).toEqual({
      ok: false,
      error: { reason: "output-secret", dispatch: "terminal", usage },
    });
    expect(deps.fetch).toHaveBeenCalledOnce();
  },
);
