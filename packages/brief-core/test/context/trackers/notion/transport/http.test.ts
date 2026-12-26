// The Notion transport's check of a token: the bot's own user, the cheapest
// read Notion answers to any integration.
import { describe, expect, it } from "vitest";
import { NotionTransports } from "../../../../../src/context/trackers/notion";
import { TicketUnreadReasons } from "../../../../../src/types";

const TOKEN = "ntn_secret_value_never_shown";

interface SeenCall {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly redirect: string | undefined;
}

function stubAnswer(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const calls: SeenCall[] = [];
  const fetch = async (
    url: string,
    init: { headers: Record<string, string>; redirect?: "error" },
  ): Promise<Response> => {
    calls.push({ url, headers: init.headers, redirect: init.redirect });
    return new Response(JSON.stringify(body), { status, headers });
  };
  return { fetch, calls };
}

function readBotUser(status: number, body: unknown) {
  const stub = stubAnswer(status, body);
  const transport = NotionTransports.HTTP.create({ fetch: stub.fetch });
  const signal = AbortSignal.timeout(transport.timeoutMs);
  return { answer: transport.readBotUser({ token: TOKEN, signal }), stub };
}

describe("readBotUser", () => {
  it("asks for the bot's own user with the token, following no redirect", async () => {
    const { answer, stub } = readBotUser(200, { object: "user", type: "bot" });

    expect(await answer).toEqual({ ok: true, value: undefined });
    expect(stub.calls).toEqual([
      {
        url: "https://api.notion.com/v1/users/me",
        headers: expect.objectContaining({ Authorization: `Bearer ${TOKEN}` }),
        redirect: "error",
      },
    ]);
  });

  it("answers a refused token as no credential, keeping only Notion's code", async () => {
    const { answer } = readBotUser(401, {
      code: "unauthorized",
      message: `token ${TOKEN} is invalid`,
    });

    expect(await answer).toEqual({
      ok: false,
      error: {
        reason: TicketUnreadReasons.NO_CREDENTIAL,
        detail: "notion answered 401 unauthorized",
      },
    });
  });

  it("answers a user of the wrong shape as no usable answer", async () => {
    const { answer } = readBotUser(200, { object: "page" });

    expect(await answer).toMatchObject({
      ok: false,
      error: { reason: TicketUnreadReasons.TIMEOUT },
    });
  });
});

describe("the wait a rate limit names", () => {
  const RESTRICTED = {
    code: "rate_limited",
    additional_data: { rate_limit_reason: "public_api_request_blocked" },
  };

  it.each([
    ["429 with whole seconds", 429, "7", {}, 7_000],
    ["529 with whole seconds", 529, "2", {}, 2_000],
    ["429 with no header", 429, undefined, {}, undefined],
    ["429 with zero seconds", 429, "0", {}, undefined],
    ["429 with a date", 429, "Fri, 01 Jan 2027 00:00:00 GMT", {}, undefined],
    ["429 for a restricted integration", 429, "7", RESTRICTED, undefined],
    ["503, whatever it names", 503, "7", {}, undefined],
  ])("is read from a %s", async (_case, status, header, body, expected) => {
    const headers: Record<string, string> =
      header === undefined ? {} : { "retry-after": header };
    const { fetch } = stubAnswer(status, body, headers);
    const transport = NotionTransports.HTTP.create({ fetch });
    const { signal } = new AbortController();

    const answer = await transport.getPage({ token: TOKEN, signal }, "p");

    expect(answer.ok || answer.error.retryAfterMs).toBe(expected);
  });
});
