import { isRateLimitResponse } from "generators/explanation";
import { describe, expect, it } from "vitest";

const signal = new AbortController().signal;

function refuse(error: object, status = 429) {
  return Response.json({ error }, { status });
}

describe("isRateLimitResponse", () => {
  it.each([
    ["a rate limit", refuse({ type: "rate_limit_error" })],
    ["a refusal with no body", new Response(null, { status: 429 })],
  ])("reads %s as one a wait clears", async (_name, response) => {
    expect(await isRateLimitResponse(response, signal)).toBe(true);
  });

  it.each([
    ["a spent quota", refuse({ code: "insufficient_quota" })],
    [
      "a spent monthly cap",
      refuse({
        type: "rate_limit_error",
        details: { error_code: "enforced_spend_limit_reached" },
      }),
    ],
    ["an outage", refuse({ type: "overloaded_error" }, 529)],
  ])("does not wait for %s", async (_name, response) => {
    expect(await isRateLimitResponse(response, signal)).toBe(false);
  });

  it("leaves an answer unread", async () => {
    const response = Response.json({ content: [] });

    expect(await isRateLimitResponse(response, signal)).toBe(false);

    expect(response.bodyUsed).toBe(false);
  });
});
