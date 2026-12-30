import { ApiErrorCodes, QUICK_ANSWER_HEADER } from "contract";
import { Hono } from "hono";
import type { Logger } from "logging";
import { HttpMethods, type HttpMethod } from "types/http";
import { describe, expect, it, vi } from "vitest";
import type { RequestLogEnv } from "../request-logging";
import { BadGateway } from "../shared-errors/api-error";
import { createErrorHandler } from "../shared-errors/on-error";
import { readQuickReads } from "./quick-reads";

const OPT_IN = { [QUICK_ANSWER_HEADER]: "1" };

const log: Logger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  child: () => log,
};

interface AskOptions {
  readonly method?: HttpMethod;
  readonly headers?: Record<string, string>;
  readonly isRateLimited?: boolean;
}

/** A route that fails on GitHub, as the real ones do, and what it was granted. */
async function ask({ isRateLimited = false, ...init }: AskOptions) {
  let isQuick = false;
  const app = new Hono<RequestLogEnv>();
  app.onError(createErrorHandler(log));
  app.all("/", (c) => {
    const quickReads = readQuickReads(c);
    isQuick = quickReads !== undefined;
    if (isRateLimited) {
      quickReads?.onRateLimit();
    }
    throw new BadGateway(ApiErrorCodes.GITHUB_UNAVAILABLE);
  });

  const response = await app.request("/", init);
  return { isQuick, isAskable: response.headers.has(QUICK_ANSWER_HEADER) };
}

describe("readQuickReads", () => {
  it("grants a read that opted in and says so on the failed answer", async () => {
    expect(await ask({ headers: OPT_IN })).toEqual({
      isQuick: true,
      isAskable: true,
    });
  });

  it("tells the caller not to ask again while GitHub is rate limiting", async () => {
    const asked = await ask({ headers: OPT_IN, isRateLimited: true });

    expect(asked).toEqual({ isQuick: true, isAskable: false });
  });

  it("leaves a caller that did not opt in waiting", async () => {
    expect(await ask({})).toEqual({ isQuick: false, isAskable: false });
  });

  it.each([
    HttpMethods.POST,
    HttpMethods.PUT,
    HttpMethods.PATCH,
    HttpMethods.DELETE,
  ])("never grants a %s", async (method) => {
    expect(await ask({ method, headers: OPT_IN })).toEqual({
      isQuick: false,
      isAskable: false,
    });
  });
});
