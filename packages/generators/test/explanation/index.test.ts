import { anthropic } from "./helpers";
import { expect, it, vi } from "vitest";
import {
  matchesExplanationOrigin,
  renderExplanationBody,
} from "../../src/explanation/body";
import {
  sendExplanationAttempt,
  checkExplanationInput,
  ExplanationFailureReasons,
  ExplanationDispatches,
  ExplanationInputChecks,
  type ExplanationUsage,
} from "../../src/explanation";

const packet = 'Instructions\n"change"\n1 +é\r\n';
const maxOutputTokens = 200;

it("quotes the whole packet with fixed framing and an inclusive cap", () => {
  const body = renderExplanationBody(packet, maxOutputTokens);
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

const request = {
  packet,
  maxInputTokens: 500,
  maxOutputTokens,
  timeoutMs: 1_000,
};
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
const usage: ExplanationUsage = {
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
  const result = await sendExplanationAttempt(request, deps);
  expect(deps.fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.openai.com/v1/responses",
    {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer synthetic-key",
      },
      body: renderExplanationBody(packet, maxOutputTokens),
      signal: expect.any(AbortSignal),
    },
  );
  expect(deps.isOutputSafe).toHaveBeenCalledExactlyOnceWith(answer);
  expect(result).toEqual({ ok: true, value: { text: answer, usage } });
});

it.each([
  { maxInputTokens: 0 },
  { maxOutputTokens: -1 },
  { timeoutMs: 0.5 },
  { maxInputTokens: Number.MAX_SAFE_INTEGER + 1 },
  { maxOutputTokens: NaN },
  { timeoutMs: Infinity },
  { timeoutMs: 2 ** 31 },
  { packet: "  " },
  { packet: "\ud800" },
])("refuses unusable packet or limits before dispatch %#", async (override) => {
  const deps = stubTransport();
  const result = await sendExplanationAttempt(
    { ...request, ...override },
    deps,
  );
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
    const result = await sendExplanationAttempt(request, deps);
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
  const result = await sendExplanationAttempt({ ...request, signal }, deps);
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(result).toEqual({
    ok: false,
    error: { reason: "cancelled", dispatch: "not-sent" },
  });
});

it("keeps a transport exception uncertain without exposing its cause", async () => {
  const deps = stubTransport();
  deps.fetch.mockRejectedValue(new Error(connection.apiKey));
  const result = await sendExplanationAttempt(request, deps);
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
    const pending = sendExplanationAttempt(request, deps);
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

it.each([
  ExplanationFailureReasons.TIMEOUT,
  ExplanationFailureReasons.CANCELLED,
])("stops a stalled body on %s", async (reason) => {
  vi.useFakeTimers();
  try {
    const controller = new AbortController();
    const cancel = vi.fn();
    const stream = new ReadableStream({ cancel });
    const deps = stubTransport();
    deps.fetch.mockResolvedValue(new Response(stream));
    const pending = sendExplanationAttempt(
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
      error: { reason, dispatch: ExplanationDispatches.UNCERTAIN },
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(deps.fetch).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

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
  const result = await sendExplanationAttempt(request, deps);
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
    const result = await sendExplanationAttempt(request, deps);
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
  expect(await sendExplanationAttempt(request, deps)).toStrictEqual({
    ok: true,
    value: { text: answer },
  });
});

it("withholds an answer past the output limit", async () => {
  const counts = { input_tokens: 500, output_tokens: 201 };
  const deps = stubTransport({ ...response, usage: counts });
  expect(await sendExplanationAttempt(request, deps)).toStrictEqual({
    ok: false,
    error: {
      reason: "limit-exceeded",
      dispatch: "terminal",
      usage: { inputTokens: 500, outputTokens: 201 },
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
  expect(await sendExplanationAttempt(request, deps)).toEqual({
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
  { model: "gpt-6.3-astra-mini" },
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
    expect(await sendExplanationAttempt(request, deps)).toEqual({
      ok: false,
      error: { reason: "invalid-response", dispatch: "terminal", usage },
    });
    expect(deps.fetch).toHaveBeenCalledOnce();
  },
);

const commentary = {
  ...message,
  phase: "commentary",
  content: [{ type: "output_text", text: "Reading the packet." }],
};
const halves = [
  { type: "output_text", text: "The refund " },
  { type: "output_text", text: "is pending.\n" },
];

it.each([
  [
    "two reasoning items",
    [{ type: "reasoning" }, { type: "reasoning" }, message],
  ],
  ["commentary before the answer", [commentary, message]],
  ["the answer in two blocks", [{ ...message, content: halves }]],
])("reads a finished OpenAI answer with %s", async (_name, output) => {
  const deps = stubTransport({ ...response, output });
  expect(await sendExplanationAttempt(request, deps)).toEqual({
    ok: true,
    value: { text: answer, usage },
  });
});

it.each(["-2026-09-14", "-20260914"])(
  "reads an answer from the dated release %s of the chosen model",
  async (date) => {
    const deps = stubTransport({ ...response, model: response.model + date });
    expect(await sendExplanationAttempt(request, deps)).toMatchObject({
      ok: true,
    });
  },
);

it.each(["in_progress", "queued", "unknown"])(
  "keeps %s dispatch uncertain",
  async (status) => {
    const deps = stubTransport({ ...response, status });
    expect(await sendExplanationAttempt(request, deps)).toEqual({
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
    expect(await sendExplanationAttempt(request, deps)).toEqual({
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
    const result = await sendExplanationAttempt(request, deps);
    expect(result).toEqual({
      ok: false,
      error: { reason: "output-secret", dispatch: "terminal", usage },
    });
    expect(deps.fetch).toHaveBeenCalledOnce();
  },
);

it("counts and sends the selected OpenAI model at the quoted effort", async () => {
  const route = {
    provider: "openai",
    model: "gpt-5.4",
    effort: "high",
  } as const;
  const reasoning = { effort: route.effort };
  const deps = stubTransport({ ...response, model: route.model, reasoning });
  deps.fetch.mockResolvedValueOnce(
    Response.json({
      object: "response.input_tokens",
      input_tokens: request.maxInputTokens,
    }),
  );
  const attempt = { ...request, route };
  expect(await checkExplanationInput(attempt, deps)).toBe(
    ExplanationInputChecks.FITS,
  );
  expect(await sendExplanationAttempt(attempt, deps)).toEqual({
    ok: true,
    value: { text: answer, usage },
  });
  expect(deps.fetch).toHaveBeenCalledTimes(2);
  for (const [, init] of deps.fetch.mock.calls) {
    const body = init?.body;
    if (typeof body !== "string") {
      throw new Error("Missing request body");
    }
    expect(JSON.parse(body)).toMatchObject({
      model: route.model,
      reasoning,
      input: packet,
      truncation: "disabled",
    });
  }
  expect(deps.fetch.mock.calls[1]?.[1]?.body).toBe(
    renderExplanationBody(packet, maxOutputTokens, route),
  );
});

const anthropicResponse = {
  model: anthropic.model,
  type: "message",
  role: "assistant",
  stop_reason: "end_turn",
  content: [
    { type: "thinking", thinking: "private" },
    { type: "text", text: answer },
  ],
  usage: {
    input_tokens: 470,
    cache_creation_input_tokens: 20,
    cache_read_input_tokens: 10,
    output_tokens: 200,
    output_tokens_details: { thinking_tokens: 150 },
  },
};

it("caps Anthropic thinking and text together and counts cached input", async () => {
  const deps = stubTransport(anthropicResponse);
  deps.connection = { ...connection, host: "https://api.anthropic.com" };
  const result = await sendExplanationAttempt(
    { ...request, route: anthropic },
    deps,
  );
  expect(result).toEqual({
    ok: true,
    value: {
      text: answer,
      usage,
    },
  });
  const body = renderExplanationBody(packet, maxOutputTokens, anthropic);
  expect(JSON.parse(body)).toEqual({
    model: anthropic.model,
    messages: [{ role: "user", content: packet }],
    output_config: { effort: "low" },
    thinking: { type: "adaptive" },
    max_tokens: 200,
    stream: false,
  });
  expect(deps.fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      redirect: "error",
      signal: expect.any(AbortSignal),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": connection.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body,
    },
  );
  expect(deps.isOutputSafe).toHaveBeenCalledExactlyOnceWith(answer);
});

it("reads an Anthropic answer in several thinking and text blocks", async () => {
  const thinking = { type: "thinking", thinking: "private" };
  const blocks = halves.map(({ text }) => ({ type: "text", text }));
  const content = [thinking, { type: "redacted_thinking" }, ...blocks];
  const deps = stubTransport({ ...anthropicResponse, content });
  deps.connection = { ...connection, host: "https://api.anthropic.com" };
  const attempt = { ...request, route: anthropic };
  expect(await sendExplanationAttempt(attempt, deps)).toEqual({
    ok: true,
    value: { text: answer, usage },
  });
});

const openRouter = {
  provider: "openrouter",
  model: "openai/gpt-5.4",
  effort: "high",
} as const;
const routerMessage = {
  role: "assistant",
  content: answer,
  reasoning: "private",
};
const routerResponse = {
  model: openRouter.model,
  choices: [{ finish_reason: "stop", message: routerMessage }],
  usage: {
    prompt_tokens: 500,
    completion_tokens: 200,
    total_tokens: 700,
    completion_tokens_details: { reasoning_tokens: 150 },
  },
};

it("checks OpenRouter locally and disables fallback and transforms", async () => {
  const deps = stubTransport(routerResponse);
  deps.connection = { ...connection, host: "https://openrouter.ai" };
  const body = renderExplanationBody(packet, maxOutputTokens, openRouter);
  const maxInputTokens = Math.ceil(Buffer.byteLength(body) / 2);
  const attempt = { ...request, route: openRouter, maxInputTokens };
  expect(await checkExplanationInput(attempt, deps)).toBe(
    ExplanationInputChecks.FITS,
  );
  expect(
    await checkExplanationInput(
      { ...attempt, maxInputTokens: maxInputTokens - 1 },
      deps,
    ),
  ).toBe(ExplanationInputChecks.TOO_LARGE);
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(JSON.parse(body)).toEqual({
    model: openRouter.model,
    messages: [{ role: "user", content: packet }],
    reasoning: { effort: "high" },
    max_tokens: 200,
    stream: false,
    transforms: [],
    plugins: [],
    provider: {
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: "deny",
    },
  });
  const result = await sendExplanationAttempt(
    { ...request, route: openRouter },
    deps,
  );
  expect(deps.fetch).toHaveBeenCalledExactlyOnceWith(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      redirect: "error",
      signal: expect.any(AbortSignal),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer synthetic-key",
      },
      body,
    },
  );
  expect(result).toEqual({ ok: true, value: { text: answer, usage } });
  expect(deps.isOutputSafe).toHaveBeenCalledExactlyOnceWith(answer);
});

it.each([
  { route: anthropic, host: connection.host },
  { route: openRouter, host: "https://api.anthropic.com" },
  { route: openRouter, host: "https://openrouter.ai.invalid" },
  { route: anthropic, host: "https://api.anthropic.com:8080" },
  { route: anthropic, host: "http://api.anthropic.com" },
  {
    route: { ...openRouter, provider: "openai" as const },
    host: "https://openrouter.ai",
  },
  {
    route: { ...openRouter, provider: "codex" as const },
    host: connection.host,
  },
])(
  "rejects a Connection for a different origin before either POST %#",
  async ({ route, host }) => {
    const deps = stubTransport();
    deps.connection = { ...connection, host };
    const attempt = { ...request, route };
    expect(matchesExplanationOrigin(route.provider, host)).toBe(false);
    expect(await checkExplanationInput(attempt, deps)).toBe(
      ExplanationInputChecks.UNCOUNTED,
    );
    expect(await sendExplanationAttempt(attempt, deps)).toMatchObject({
      ok: false,
      error: { dispatch: "not-sent" },
    });
    expect(deps.fetch).not.toHaveBeenCalled();
  },
);

it.each([
  { model: "different" },
  { stop_reason: "max_tokens" },
  { stop_reason: "refusal" },
  { content: [{ type: "tool_use" }, { type: "text", text: answer }] },
])(
  "rejects a substituted or unfinished Anthropic answer %#",
  async (override) => {
    const deps = stubTransport({ ...anthropicResponse, ...override });
    deps.connection = { ...connection, host: "https://api.anthropic.com" };
    const result = await sendExplanationAttempt(
      { ...request, route: anthropic },
      deps,
    );
    expect(result).toEqual({
      ok: false,
      error: { reason: "invalid-response", dispatch: "terminal", usage },
    });
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(deps.isOutputSafe).not.toHaveBeenCalled();
  },
);

it.each([
  { model: "different" },
  { choices: [{ finish_reason: "length", message: routerMessage }] },
  {
    choices: [
      {
        finish_reason: "stop",
        message: { ...routerMessage, tool_calls: [{}] },
      },
    ],
  },
  {
    choices: [
      {
        finish_reason: "stop",
        message: { ...routerMessage, refusal: "private" },
      },
    ],
  },
])(
  "rejects a substituted or unfinished OpenRouter answer %#",
  async (override) => {
    const deps = stubTransport({ ...routerResponse, ...override });
    deps.connection = { ...connection, host: "https://openrouter.ai" };
    const result = await sendExplanationAttempt(
      { ...request, route: openRouter },
      deps,
    );
    expect(result).toEqual({
      ok: false,
      error: { reason: "invalid-response", dispatch: "terminal", usage },
    });
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(deps.isOutputSafe).not.toHaveBeenCalled();
  },
);

it.each([
  { route: openRouter, host: "https://openrouter.ai", body: routerResponse },
  {
    route: anthropic,
    host: "https://api.anthropic.com",
    body: anthropicResponse,
  },
])(
  "withholds a $route.provider answer past the output limit",
  async ({ route, host, body }) => {
    const deps = stubTransport(body);
    deps.connection = { ...connection, host };
    const result = await sendExplanationAttempt(
      { ...request, route, maxOutputTokens: 199 },
      deps,
    );
    expect(result).toEqual({
      ok: false,
      error: { reason: "limit-exceeded", dispatch: "terminal", usage },
    });
    expect(deps.isOutputSafe).not.toHaveBeenCalled();
  },
);

it.each([
  { route: openRouter, host: "https://openrouter.ai", body: routerResponse },
  {
    route: anthropic,
    host: "https://api.anthropic.com",
    body: anthropicResponse,
  },
])(
  "keeps a $route.provider answer that read more input than the limit",
  async ({ route, host, body }) => {
    const deps = stubTransport(body);
    deps.connection = { ...connection, host };
    const attempt = { ...request, route, maxInputTokens: 499 };
    expect(await sendExplanationAttempt(attempt, deps)).toEqual({
      ok: true,
      value: { text: answer, usage },
    });
  },
);

it.each([
  "",
  "a\nb",
  "openai/gpt-5.4:online",
  "openrouter/auto",
  "openrouter/free",
  "@preset/test",
])(
  "refuses invalid model ids and implicit tools or routing %#",
  async (model) => {
    const deps = stubTransport();
    deps.connection = { ...connection, host: "https://openrouter.ai" };
    const attempt = { ...request, route: { ...openRouter, model } };
    expect(await checkExplanationInput(attempt, deps)).toBe(
      ExplanationInputChecks.UNCOUNTED,
    );
    expect(await sendExplanationAttempt(attempt, deps)).toEqual({
      ok: false,
      error: { reason: "invalid-request", dispatch: "not-sent" },
    });
    expect(deps.fetch).not.toHaveBeenCalled();
  },
);

it("does not send an OpenRouter body that exceeds its allowance", async () => {
  const deps = stubTransport(routerResponse);
  deps.connection = { ...connection, host: "https://openrouter.ai" };
  const body = renderExplanationBody(packet, maxOutputTokens, openRouter);
  const attempt = {
    ...request,
    route: openRouter,
    maxInputTokens: Math.ceil(Buffer.byteLength(body) / 2) - 1,
  };
  expect(await sendExplanationAttempt(attempt, deps)).toEqual({
    ok: false,
    error: { reason: "limit-exceeded", dispatch: "not-sent" },
  });
  expect(deps.fetch).not.toHaveBeenCalled();
});

it("measures and sends restricted OpenRouter requests", async () => {
  const deps = stubTransport({
    ...routerResponse,
    usage: { prompt_tokens: 100, completion_tokens: 200 },
  });
  deps.connection = { ...connection, host: "https://openrouter.ai" };
  const providerRouting = {
    zdr: true,
    only: ["allowed"],
    data_collection: "allow",
    require_parameters: false,
    allow_fallbacks: true,
  };
  const route = { ...openRouter, providerRouting };
  const body = renderExplanationBody(packet, maxOutputTokens, route);
  expect(JSON.parse(body).provider).toEqual({
    zdr: true,
    only: ["allowed"],
    data_collection: "deny",
    require_parameters: true,
    allow_fallbacks: false,
  });
  const maxInputTokens = Math.ceil(Buffer.byteLength(body) / 2);
  const attempt = { ...request, route, maxInputTokens };
  expect(
    await checkExplanationInput(
      { ...attempt, maxInputTokens: maxInputTokens - 1 },
      deps,
    ),
  ).toBe(ExplanationInputChecks.TOO_LARGE);
  expect(await checkExplanationInput(attempt, deps)).toBe(
    ExplanationInputChecks.FITS,
  );
  expect((await sendExplanationAttempt(attempt, deps)).ok).toBe(true);
  expect(deps.fetch.mock.calls[0]?.[1]?.body).toBe(body);
});

it("rejects unknown OpenRouter restrictions before sending any comparison", async () => {
  const deps = stubTransport(routerResponse);
  deps.connection = { ...connection, host: "https://openrouter.ai" };
  const route = { ...openRouter, providerRouting: { unknown: true } };
  expect(await checkExplanationInput({ ...request, route }, deps)).toBe(
    ExplanationInputChecks.UNCOUNTED,
  );
  expect((await sendExplanationAttempt({ ...request, route }, deps)).ok).toBe(
    false,
  );
  expect(deps.fetch).not.toHaveBeenCalled();
});
