import type { GrantRowId } from "persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRunningRenewals } from "./running-renewals";

const GRANT = 1n as GrantRowId;
const OTHER_GRANT = 2n as GrantRowId;
const LONGEST_WAIT_MS = 8_000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createRunningRenewals", () => {
  it("waits for a grant's running renewal to end", async () => {
    const renewals = createRunningRenewals();
    const end = renewals.start(GRANT);
    const onEnded = vi.fn();
    void renewals.waitForEnd(GRANT).then(onEnded);

    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS - 1);
    expect(onEnded).not.toHaveBeenCalled();
    end();
    await vi.advanceTimersByTimeAsync(0);

    expect(onEnded).toHaveBeenCalledWith(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits for no other grant's renewal, nor for one that has ended", async () => {
    const renewals = createRunningRenewals();
    const end = renewals.start(GRANT);

    expect(await renewals.waitForEnd(OTHER_GRANT)).toBe(false);
    end();
    expect(await renewals.waitForEnd(GRANT)).toBe(false);
  });

  it("gives up on a renewal that never ends", async () => {
    const renewals = createRunningRenewals();
    renewals.start(GRANT);
    const onEnded = vi.fn();
    void renewals.waitForEnd(GRANT).then(onEnded);

    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);

    expect(onEnded).toHaveBeenCalledWith(false);
  });

  it("keeps the next renewal when the one before it ends late", async () => {
    const renewals = createRunningRenewals();
    const endFirst = renewals.start(GRANT);
    const endSecond = renewals.start(GRANT);
    endFirst();
    const waiting = renewals.waitForEnd(GRANT);
    endSecond();

    expect(await waiting).toBe(true);
  });
});
