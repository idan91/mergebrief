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

function stubAnswer(status: number, body: unknown) {
  const calls: SeenCall[] = [];
  const fetch = async (
    url: string,
    init: { headers: Record<string, string>; redirect?: "error" },
  ): Promise<Response> => {
    calls.push({ url, headers: init.headers, redirect: init.redirect });
    return new Response(JSON.stringify(body), { status });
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
