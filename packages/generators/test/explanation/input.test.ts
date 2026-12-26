import { anthropic } from "./helpers";
import { expect, it, vi } from "vitest";
import { checkExplanationInput } from "../../src/explanation";
import { renderExplanationBody } from "../../src/explanation/body";

const request = {
  packet: "Whole comparison\n1 +é\n",
  inputTokens: 200,
  maxOutputTokens: 900,
  timeoutMs: 1000,
};
const connection = {
  host: "https://api.openai.com",
  apiKey: "synthetic",
  verified: true,
};

function countResponse(tokens: number) {
  return Response.json({
    object: "response.input_tokens",
    input_tokens: tokens,
  });
}

it("counts the exact text without generating or following redirects", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(countResponse(200));
  expect(await checkExplanationInput(request, { connection, fetch })).toBe(
    true,
  );
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.openai.com/v1/responses/input_tokens",
    expect.objectContaining({
      method: "POST",
      redirect: "error",
      signal: expect.any(AbortSignal),
    }),
  );
  const body = fetch.mock.calls[0]?.[1]?.body;
  if (typeof body !== "string") {
    throw new Error("Missing count body");
  }
  const wire = renderExplanationBody(request.packet, request.maxOutputTokens);
  const count = JSON.parse(body);
  expect(count).toEqual({
    model: "gpt-6.3-astra",
    input: request.packet,
    truncation: "disabled",
    tools: [],
    tool_choice: "none",
  });
  expect(JSON.parse(wire)).toMatchObject(count);
});

it.each([
  countResponse(201),
  countResponse(0),
  Response.json({ input_tokens: 1 }),
  new Response(" ".repeat(5000)),
  new Response(null, { status: 429 }),
  new Response("invalid"),
])("refuses an unsafe count without retrying", async (response) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
  expect(await checkExplanationInput(request, { connection, fetch })).toBe(
    false,
  );
  expect(fetch).toHaveBeenCalledOnce();
});

it("refuses other hosts before forwarding the packet", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const other = { ...connection, host: "https://other.invalid" };
  expect(
    await checkExplanationInput(request, { connection: other, fetch }),
  ).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("bounds a stalled count even when the transport ignores cancellation", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    () => new Promise(() => undefined),
  );
  const pending = checkExplanationInput(
    { ...request, timeoutMs: 10 },
    { connection, fetch },
  );
  expect(await pending).toBe(false);
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
}, 500);

it("counts the entire Anthropic message on the pinned host", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ input_tokens: request.inputTokens }));
  const deps = {
    connection: { ...connection, host: "https://api.anthropic.com" },
    fetch,
  };
  expect(
    await checkExplanationInput({ ...request, route: anthropic }, deps),
  ).toBe(true);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.anthropic.com/v1/messages/count_tokens",
    {
      method: "POST",
      redirect: "error",
      signal: expect.any(AbortSignal),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": connection.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: expect.any(String),
    },
  );
  const body = fetch.mock.calls[0]?.[1]?.body;
  if (typeof body !== "string") {
    throw new Error("Missing count body");
  }
  expect(JSON.parse(body)).toEqual({
    model: anthropic.model,
    messages: [{ role: "user", content: request.packet }],
    output_config: { effort: "low" },
    thinking: { type: "adaptive" },
  });
});

it.each([
  { input_tokens: request.inputTokens + 1 },
  { input_tokens: 0 },
  { input_tokens: 1.5 },
  { input_tokens: 1, error: { message: "private" } },
])(
  "rejects unsafe Anthropic input counts without retrying %#",
  async (body) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json(body));
    const deps = {
      connection: { ...connection, host: "https://api.anthropic.com" },
      fetch,
    };
    expect(
      await checkExplanationInput({ ...request, route: anthropic }, deps),
    ).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
  },
);
