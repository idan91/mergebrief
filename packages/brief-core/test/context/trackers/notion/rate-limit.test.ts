/**
 * A refusal for the rate limit is waited out only when Notion names a wait
 * that ends inside the read's own time. A list refused while it was read
 * ahead is asked for again when the walk needs it, and stops every other read
 * ahead until the wait is over.
 */
import { describe, expect, it } from "vitest";
import { ReadAheadBudget } from "../../../../src/context/trackers/notion/read-ahead-budget";
import { waitOutRateLimits } from "../../../../src/context/trackers/notion/rate-limit";
import type { ReadResult } from "../../../../src/context/trackers/read-failure";
import { TicketUnreadReasons } from "../../../../src/types";
import {
  makeSections,
  readTicket,
  renderOneByOne,
  stubNotion,
} from "./helpers";

const SHORT_WAIT_MS = 30;
const LONG_WAIT_MS = 45_000;
const SESSION = { token: "synthetic", signal: new AbortController().signal };

function refuseFor(retryAfterMs?: number): ReadResult<never> {
  const error = {
    reason: TicketUnreadReasons.RATE_LIMITED,
    detail: "notion answered 429",
  };
  return {
    ok: false,
    error: retryAfterMs === undefined ? error : { ...error, retryAfterMs },
  };
}

/** A transport that refuses the first `times` page reads. */
function stubRefusals(times: number, retryAfterMs?: number) {
  const { transport } = stubNotion([]);
  const calls: number[] = [];
  const getPage: typeof transport.getPage = async (session, pageId) => {
    calls.push(Date.now());
    return calls.length <= times
      ? refuseFor(retryAfterMs)
      : transport.getPage(session, pageId);
  };
  return { transport: { ...transport, getPage }, calls };
}

function makeWait(msLeft: number, signal = SESSION.signal) {
  const budget = new ReadAheadBudget();
  return { deadline: Date.now() + msLeft, signal, budget };
}

describe("waitOutRateLimits", () => {
  it("asks again once the named wait is over, as often as it is refused", async () => {
    const { transport, calls } = stubRefusals(2, SHORT_WAIT_MS);
    const started = Date.now();
    const patient = waitOutRateLimits(transport, makeWait(5_000));

    const page = await patient.getPage(SESSION, "p");

    expect(page.ok).toBe(true);
    expect(calls).toHaveLength(3);
    const waitedMs = Date.now() - started;
    expect(waitedMs).toBeGreaterThanOrEqual(2 * SHORT_WAIT_MS - 2);
  });

  it.each([
    ["ends after the read's own time", LONG_WAIT_MS],
    ["is not named", undefined],
  ])("answers the refusal at once when the wait %s", async (_case, waitMs) => {
    const { transport, calls } = stubRefusals(1, waitMs);
    const patient = waitOutRateLimits(transport, makeWait(5_000));
    const page = await patient.getPage(SESSION, "p");
    expect(page).toMatchObject({
      ok: false,
      error: { reason: TicketUnreadReasons.RATE_LIMITED },
    });
    expect(calls).toHaveLength(1);
  });

  it("stops waiting when the read is aborted", async () => {
    const { transport, calls } = stubRefusals(1, 4_000);
    const controller = new AbortController();
    const wait = makeWait(5_000, controller.signal);
    const asking = waitOutRateLimits(transport, wait).getPage(SESSION, "p");
    setTimeout(() => controller.abort(), 5);
    const started = Date.now();

    expect(await asking).toMatchObject({ ok: false });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(calls).toHaveLength(1);
  });
});

describe("a ticket refused for its rate limit", () => {
  it("is read whole when the wait fits", async () => {
    const body = makeSections(6);
    const refused = new Set(["s1", "s2", "s3"]);
    const notion = stubNotion(body, {
      delayMs: () => 2,
      answer: (blockId, times) =>
        refused.has(blockId) && times === 1
          ? refuseFor(SHORT_WAIT_MS)
          : undefined,
    });
    const { text } = await readTicket(notion.transport);
    expect(text).toBe(renderOneByOne(body).text);
  });

  it("keeps what it read when the wait is too long, and reads ahead no more", async () => {
    const budget = new ReadAheadBudget();
    const notion = stubNotion(makeSections(9), {
      delayMs: () => 2,
      answer: (blockId) =>
        blockId === "s1" ? refuseFor(LONG_WAIT_MS) : undefined,
    });

    const { text, logs } = await readTicket(notion.transport, { budget });

    expect(text).toBe("Section 0\n  Detail 0\nSection 1");
    expect(logs[0]).toContain("block walk ended early (rate-limited)");
    expect(budget.tryStart()).toBe(false);
  });
});
