// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { QUICK_READ } from "../data/apiFetch";
import { ASK_AGAIN_DELAYS_MS, useAskAgain, type AskAgain } from "./useAskAgain";

const [FIRST_DELAY_MS = 0] = ASK_AGAIN_DELAYS_MS;
const LONG_AFTER_MS = 120_000;

function mockAsk(isUnanswered: boolean) {
  return vi.fn<AskAgain>(async () => isUnanswered);
}

function renderAskAgain(gaveUpEarly: boolean, ask: AskAgain) {
  return renderHook((early: boolean) => useAskAgain(early, ask), {
    initialProps: gaveUpEarly,
  });
}

async function wait(ms: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useAskAgain", () => {
  it("never asks when the api did not give up early", async () => {
    const ask = mockAsk(true);
    renderAskAgain(false, ask);

    await wait(LONG_AFTER_MS);

    expect(ask).not.toHaveBeenCalled();
  });

  it("stops after a fixed number of asks, the last one waiting its turn", async () => {
    const ask = mockAsk(true);
    renderAskAgain(true, ask);

    await wait(LONG_AFTER_MS);

    const inits = ask.mock.calls.map(([init]) => init);
    expect(inits).toEqual([QUICK_READ, QUICK_READ, QUICK_READ, {}]);
  });

  it("stops at the first answer", async () => {
    const ask = mockAsk(false);
    renderAskAgain(true, ask);

    await wait(LONG_AFTER_MS);

    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("stops once the failure is settled", async () => {
    const ask = mockAsk(true);
    const { rerender } = renderAskAgain(true, ask);
    await wait(FIRST_DELAY_MS);

    rerender(false);
    await wait(LONG_AFTER_MS);

    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("stops and tells the running ask once the screen is gone", async () => {
    const ask = vi.fn<AskAgain>(() => new Promise(() => {}));
    const { unmount } = renderAskAgain(true, ask);
    await wait(FIRST_DELAY_MS);

    unmount();
    await wait(LONG_AFTER_MS);

    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it("asks for the list on screen when a timer fires before passive effects", async () => {
    const asked: string[] = [];
    const { rerender } = renderHook(
      ({ list }) => {
        useAskAgain(true, async () => {
          asked.push(list);
          return false;
        });
        useLayoutEffect(() => {
          if (list === "second") {
            vi.advanceTimersByTime(FIRST_DELAY_MS);
          }
        }, [list]);
      },
      { initialProps: { list: "first" } },
    );

    rerender({ list: "second" });
    await wait(0);

    expect(asked).toEqual(["second"]);
  });
});
