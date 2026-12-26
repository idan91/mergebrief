import { describe, expect, it } from "vitest";
import { createAnthropicClient } from "../src/adapters/anthropic";
import { createOpenAiClient } from "../src/adapters/openai";
import { stubCapturingFetch, type CapturingFetch } from "./helpers";

const MODEL = "test-model";
const HOUR_S = 3_600;
const HOUR_MS = 3_600_000;

function stubRefusingFetch(headers: Record<string, string>): CapturingFetch {
  return stubCapturingFetch(() =>
    Response.json(
      { error: { message: "slow down" } },
      { status: 429, headers },
    ),
  );
}

function inOneHour(): string {
  return new Date(Date.now() + HOUR_MS).toUTCString();
}

const LONG_WAITS: [string, Record<string, string>][] = [
  ["seconds", { "retry-after": String(HOUR_S) }],
  ["milliseconds", { "retry-after-ms": String(HOUR_MS) }],
  ["a date", { "retry-after": inOneHour() }],
];

const CLIENTS: [string, (capturing: CapturingFetch) => Promise<unknown>][] = [
  [
    "anthropic",
    ({ fetch }) =>
      createAnthropicClient({ apiKey: "test-key", fetch }).models.retrieve(
        MODEL,
      ),
  ],
  [
    "openai",
    ({ fetch }) =>
      createOpenAiClient({
        apiKey: "test-key",
        baseUrl: "https://api.example/v1",
        fetch,
      }).models.retrieve(MODEL),
  ],
];

describe.each(CLIENTS)("a refusal the %s client meets", (_provider, call) => {
  it.each(LONG_WAITS)(
    "is thrown at once when it asks for an hour in %s",
    async (_form, headers) => {
      const capturing = stubRefusingFetch(headers);

      await expect(call(capturing)).rejects.toMatchObject({
        status: 429,
        message: expect.stringContaining("slow down"),
      });

      expect(capturing.requests).toHaveLength(1);
    },
  );

  it("is retried by the SDK when the wait it asks for is short", async () => {
    const capturing = stubRefusingFetch({ "retry-after-ms": "1" });

    await expect(call(capturing)).rejects.toMatchObject({ status: 429 });

    expect(capturing.requests).toHaveLength(3);
  });
});
