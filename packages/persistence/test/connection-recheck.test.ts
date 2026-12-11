// Asking for a Connection's check again from a request or a job: never
// waited on, never thrown, and at most once per interval for each type.
import { ConnectionTypes, type ConnectionType } from "types/connections";
import { describe, expect, it, vi } from "vitest";
import { CONNECTION_RECHECK_MIN_INTERVAL_MS } from "../src/stores/connections/consts";
import { createConnectionRecheck } from "../src/stores/connections/recheck";
import {
  RecheckOutcomes,
  type RecheckRequest,
} from "../src/stores/connections/types";

interface RecheckStub {
  readonly asked: { type: ConnectionType; at: number }[];
  readonly store: {
    requestRecheck(type: ConnectionType, now: Date): Promise<RecheckRequest>;
  };
}

function stubRecheckStore(
  answer: () => Promise<RecheckRequest> = () =>
    Promise.resolve({ outcome: RecheckOutcomes.QUEUED }),
): RecheckStub {
  const asked: { type: ConnectionType; at: number }[] = [];
  return {
    asked,
    store: {
      requestRecheck(type, now) {
        asked.push({ type, at: now.getTime() });
        return answer();
      },
    },
  };
}

describe("asking for a Connection's check again", () => {
  it("asks once however often it is asked within the interval", () => {
    const stub = stubRecheckStore();
    let nowMs = 1_000;
    const recheck = createConnectionRecheck({
      store: stub.store,
      onFailure: vi.fn(),
      now: () => new Date(nowMs),
    });

    recheck(ConnectionTypes.GITHUB);
    nowMs += CONNECTION_RECHECK_MIN_INTERVAL_MS - 1;
    recheck(ConnectionTypes.GITHUB);
    recheck(ConnectionTypes.GITHUB);

    expect(stub.asked).toEqual([{ type: ConnectionTypes.GITHUB, at: 1_000 }]);
  });

  it("asks again once the interval has passed", () => {
    const stub = stubRecheckStore();
    let nowMs = 1_000;
    const recheck = createConnectionRecheck({
      store: stub.store,
      onFailure: vi.fn(),
      now: () => new Date(nowMs),
    });

    recheck(ConnectionTypes.GITHUB);
    nowMs += CONNECTION_RECHECK_MIN_INTERVAL_MS;
    recheck(ConnectionTypes.GITHUB);

    expect(stub.asked).toHaveLength(2);
  });

  it("tells onFailure of a request that fails, and never throws", async () => {
    const stub = stubRecheckStore(() =>
      Promise.reject(new Error("connection reset")),
    );
    const onFailure = vi.fn();
    const recheck = createConnectionRecheck({
      store: stub.store,
      onFailure,
    });

    expect(() => recheck(ConnectionTypes.GITHUB)).not.toThrow();

    await vi.waitFor(() =>
      expect(onFailure).toHaveBeenCalledWith(
        expect.any(Error),
        ConnectionTypes.GITHUB,
      ),
    );
  });

  it("keeps each type's interval apart", () => {
    const stub = stubRecheckStore();
    const recheck = createConnectionRecheck({
      store: stub.store,
      onFailure: vi.fn(),
      now: () => new Date(1_000),
    });

    recheck(ConnectionTypes.NOTION);
    recheck(ConnectionTypes.JIRA);
    recheck(ConnectionTypes.NOTION);

    expect(stub.asked).toEqual([
      { type: ConnectionTypes.NOTION, at: 1_000 },
      { type: ConnectionTypes.JIRA, at: 1_000 },
    ]);
  });
});
