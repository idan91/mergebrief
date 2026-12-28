import { expect, it, vi } from "vitest";
import {
  checkExplanationInput,
  ExplanationDispatches,
  ExplanationFailureReasons,
  ExplanationInputChecks,
  sendExplanationAttempt,
} from "../../src/explanation";
import type { ExplanationRoute } from "../../src/explanation/body";

const HOSTS = {
  openai: "https://api.openai.com",
  openrouter: "https://openrouter.ai",
} as const;
const OPENAI: ExplanationRoute = {
  provider: "openai",
  model: "gpt-4.1",
  effort: "medium",
};
const OPENROUTER: ExplanationRoute = {
  provider: "openrouter",
  model: "vendor/plain",
  effort: "medium",
};
const ANSWER = "The refund is pending.\n";
const NO_EFFORT =
  "Unsupported parameter: 'reasoning.effort' is not supported with this model.";
const NO_ENDPOINT =
  "No endpoints found that can handle the requested parameters.";

function refuse(status: number, message: string): () => Response {
  return () => Response.json({ error: { message } }, { status });
}

function answerOpenAi(reasoning?: unknown): () => Response {
  const text = { type: "output_text", text: ANSWER };
  const message = {
    type: "message",
    role: "assistant",
    status: "completed",
    content: [text],
  };
  return () =>
    Response.json({
      status: "completed",
      model: OPENAI.model,
      reasoning,
      output: [message],
    });
}

function answerOpenRouter(): Response {
  const message = { role: "assistant", content: ANSWER };
  const choices = [{ finish_reason: "stop", message }];
  return Response.json({ model: OPENROUTER.model, choices });
}

function countTokens(): Response {
  return Response.json({ object: "response.input_tokens", input_tokens: 9 });
}

function makeAttempt(route: ExplanationRoute) {
  const limits = {
    maxInputTokens: 900,
    maxOutputTokens: 200,
    timeoutMs: 1_000,
  };
  return { packet: "Explain.\n1 +a\n", route, ...limits };
}

function makeTransport(host: string, ...answers: readonly (() => Response)[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const answer of answers) {
    fetch.mockImplementationOnce(async () => answer());
  }
  const connection = { verified: true, host, apiKey: "synthetic-key" };
  return { connection, fetch, isOutputSafe: () => true };
}

function readBodies(transport: ReturnType<typeof makeTransport>): unknown[] {
  return transport.fetch.mock.calls.map(([, init]) => {
    const body = init?.body;
    return typeof body === "string" ? JSON.parse(body) : undefined;
  });
}

it.each([
  [
    "OpenAI, which echoes no effort",
    OPENAI,
    refuse(400, NO_EFFORT),
    answerOpenAi({ effort: null }),
  ],
  [
    "OpenAI, which leaves the setting out",
    OPENAI,
    refuse(400, NO_EFFORT),
    answerOpenAi(),
  ],
  ["OpenRouter", OPENROUTER, refuse(404, NO_ENDPOINT), answerOpenRouter],
] as const)(
  "asks a model without a reasoning setting again: %s",
  async (_name, route, refusal, answer) => {
    const host = route.provider === "openai" ? HOSTS.openai : HOSTS.openrouter;
    const transport = makeTransport(host, refusal, answer);
    const result = await sendExplanationAttempt(makeAttempt(route), transport);
    expect(result).toEqual({ ok: true, value: { text: ANSWER } });
    const [first, second] = readBodies(transport);
    expect(first).toEqual({
      ...Object(second),
      reasoning: { effort: "medium" },
    });
    expect(second).not.toHaveProperty("reasoning");
  },
);

it("counts the input of a model without a reasoning setting", async () => {
  const refusal = refuse(400, NO_EFFORT);
  const transport = makeTransport(HOSTS.openai, refusal, countTokens);
  expect(await checkExplanationInput(makeAttempt(OPENAI), transport)).toBe(
    ExplanationInputChecks.FITS,
  );
  expect(readBodies(transport)[1]).not.toHaveProperty("reasoning");
});

it.each([
  ["another setting", OPENAI, refuse(400, "Unsupported parameter: 'tools'.")],
  ["the key", OPENAI, refuse(401, NO_EFFORT)],
  ["a busy provider", OPENAI, refuse(429, NO_EFFORT)],
  ["an unknown model", OPENROUTER, refuse(404, "Model not found")],
  [
    "a reply too long to read",
    OPENAI,
    refuse(400, "x".repeat(5_000) + NO_EFFORT),
  ],
] as const)("asks once when the refusal is about %s", async (_, route, no) => {
  const host = route.provider === "openai" ? HOSTS.openai : HOSTS.openrouter;
  const transport = makeTransport(host, no, answerOpenAi());
  const result = await sendExplanationAttempt(makeAttempt(route), transport);
  expect(transport.fetch).toHaveBeenCalledOnce();
  expect(result).toEqual({
    ok: false,
    error: {
      reason: ExplanationFailureReasons.HTTP,
      dispatch: ExplanationDispatches.TERMINAL,
    },
  });
});

it("asks twice at most", async () => {
  const refusal = refuse(400, NO_EFFORT);
  const transport = makeTransport(HOSTS.openai, refusal, refusal);
  const result = await sendExplanationAttempt(makeAttempt(OPENAI), transport);
  expect(transport.fetch).toHaveBeenCalledTimes(2);
  expect(result.ok).toBe(false);
});

it("still wants the effort it asked for in the answer", async () => {
  const answer = answerOpenAi({ effort: null });
  const transport = makeTransport(HOSTS.openai, answer);
  const result = await sendExplanationAttempt(makeAttempt(OPENAI), transport);
  expect(result).toMatchObject({
    ok: false,
    error: { reason: ExplanationFailureReasons.INVALID_RESPONSE },
  });
});
