// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Suspense, use, useEffect, useState, useTransition } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useKeyedStore } from "./useKeyedStore";

const NEVER_SETTLES = new Promise<void>(() => {});

interface HostCommit {
  storeKey: string;
  ticks: number;
  store: object;
  switchKey: () => void;
  tick: () => void;
}

interface SwitchingHostProps {
  onCommit: (commit: HostCommit) => void;
}

function PendingPage({ storeKey }: { storeKey: string }) {
  if (storeKey === "b") {
    use(NEVER_SETTLES);
  }
  return null;
}

/** Switches its key in a transition whose page never arrives. */
function SwitchingHost({ onCommit }: SwitchingHostProps) {
  const [storeKey, setStoreKey] = useState("a");
  const [ticks, setTicks] = useState(0);
  const [, startSwitch] = useTransition();
  const store = useKeyedStore<object>(storeKey, () => ({}));
  const switchKey = () => {
    startSwitch(() => {
      setStoreKey("b");
    });
  };
  const tick = () => {
    setTicks(ticks + 1);
  };
  useEffect(() => {
    onCommit({ storeKey, ticks, store, switchKey, tick });
  });

  return (
    <Suspense fallback={null}>
      <PendingPage storeKey={storeKey} />
    </Suspense>
  );
}

afterEach(cleanup);

describe("useKeyedStore", () => {
  it("keeps one store while the key holds", () => {
    const create = vi.fn(() => ({}));
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, create),
      { initialProps: { storeKey: "a" } },
    );
    const first = result.current;

    rerender({ storeKey: "a" });

    expect(result.current).toBe(first);
  });

  it("builds a fresh store for a new key", () => {
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, () => ({ storeKey })),
      { initialProps: { storeKey: "a" } },
    );
    const first = result.current;

    rerender({ storeKey: "b" });

    expect(result.current).not.toBe(first);
    expect(result.current.storeKey).toBe("b");
  });

  it("starts a returning key over rather than restoring its store", () => {
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, () => ({})),
      { initialProps: { storeKey: "a" } },
    );
    const first = result.current;

    rerender({ storeKey: "b" });
    rerender({ storeKey: "a" });

    expect(result.current).not.toBe(first);
  });

  it("tells the factory the mount from a later key", () => {
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, (mounting) => ({ mounting })),
      { initialProps: { storeKey: "a" } },
    );
    const mounted = result.current;

    rerender({ storeKey: "b" });

    expect(mounted.mounting).toBe(true);
    expect(result.current.mounting).toBe(false);
  });

  it("keeps the committed key's store when a pending switch is interrupted", async () => {
    const commits: HostCommit[] = [];
    render(<SwitchingHost onCommit={(commit) => commits.push(commit)} />);
    const mounted = commits.at(-1);

    await act(async () => {
      commits.at(-1)?.switchKey();
    });
    await act(async () => {
      commits.at(-1)?.tick();
    });

    const interrupting = commits.at(-1);
    expect(interrupting?.storeKey).toBe("a");
    expect(interrupting?.ticks).toBe(1);
    expect(interrupting?.store).toBe(mounted?.store);
  });
});
