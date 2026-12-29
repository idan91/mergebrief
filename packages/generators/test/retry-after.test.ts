import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createAnthropicClient } from "../src/adapters/anthropic";
import { createOpenAiClient } from "../src/adapters/openai";
import { stubCapturingFetch, type CapturingFetch } from "./helpers";

const MODEL = "test-model";
const HOUR_S = 3_600;
const HOUR_MS = 3_600_000;
const OVER_A_MINUTE_S = 61;
const MS_PER_SECOND = 1_000;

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

  it("is sent again after an outage that asks for more than a minute", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const headers = { "retry-after": String(OVER_A_MINUTE_S) };
    const replies = [
      Response.json({ error: { message: "down" } }, { status: 503, headers }),
    ];
    const capturing = stubCapturingFetch(
      () => replies.shift() ?? Response.json({ id: MODEL }),
    );

    const [answer] = await Promise.all([
      call(capturing),
      vi.advanceTimersByTimeAsync(OVER_A_MINUTE_S * MS_PER_SECOND),
    ]);

    expect(answer).toMatchObject({ id: MODEL });
    expect(capturing.requests).toHaveLength(2);
  });

  it("is retried by the SDK when the wait it asks for is short", async () => {
    const capturing = stubRefusingFetch({ "retry-after-ms": "1" });

    await expect(call(capturing)).rejects.toMatchObject({ status: 429 });

    expect(capturing.requests).toHaveLength(3);
  });
});
