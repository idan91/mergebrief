import { describe, expect, it } from "vitest";
import { parseRetryAfterSeconds } from "../src/index";

describe("parseRetryAfterSeconds", () => {
  const RETRY_AT = "Wed, 21 Oct 2026 07:28:00 GMT";
  const RETRY_AT_MS = Date.UTC(2026, 9, 21, 7, 28, 0);
  const JUST_UNDER_TWO_MINUTES_MS = 119_500;
  const FIVE_SECONDS_MS = 5_000;

  it("reads whole seconds", () => {
    expect(parseRetryAfterSeconds("120", RETRY_AT_MS)).toEqual({
      ok: true,
      value: 120,
    });
    expect(parseRetryAfterSeconds("0", RETRY_AT_MS)).toEqual({
      ok: true,
      value: 0,
    });
  });

  it("reads the seconds until an HTTP-date, rounded up", () => {
    const nowMs = RETRY_AT_MS - JUST_UNDER_TWO_MINUTES_MS;

    expect(parseRetryAfterSeconds(RETRY_AT, nowMs)).toEqual({
      ok: true,
      value: 120,
    });
  });

  it("reads an HTTP-date in the past as no wait", () => {
    const nowMs = RETRY_AT_MS + FIVE_SECONDS_MS;

    expect(parseRetryAfterSeconds(RETRY_AT, nowMs)).toEqual({
      ok: true,
      value: 0,
    });
  });

  it.each([
    "soon",
    "1.5",
    "-3",
    "12s",
    "99999999999999999999",
    "Wed, 21 Oct 2026 07:28:00",
    "Wed, 21 Oct 2026 07:28:00 PST",
    "21 Oct 2026 07:28:00 GMT",
    "Wednesday, 21-Oct-26 07:28:00 GMT",
    "Wed, 99 Oct 2026 07:28:00 GMT",
  ])("refuses a retry-after of %s", (retryAfter) => {
    expect(parseRetryAfterSeconds(retryAfter, RETRY_AT_MS)).toMatchObject({
      ok: false,
    });
  });
});
