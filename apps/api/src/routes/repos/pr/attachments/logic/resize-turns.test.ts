import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeNeverAbortingSignal } from "../../../../../../test/signals";
import { PREVIEW_TURN_LIMITS } from "../consts";
import type { ResizeTurn, ResizeTurns } from "../types";
import { createResizeTurns } from "./resize-turns";

const LIMIT = 4;
const MAX_WAIT_MS = 10_000;
const MAX_WAITING = 64;

describe("createResizeTurns", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("grants four turns at once without waiting", async () => {
    const turns = createResizeTurns(
      LIMIT,
      MAX_WAIT_MS,
      MAX_WAITING,
      PREVIEW_TURN_LIMITS,
    );

    const granted = await Promise.all(
      Array.from({ length: LIMIT }, () =>
        turns.waitForTurn(makeNeverAbortingSignal()),
      ),
    );

    expect(granted.every((turn) => turn !== undefined)).toBe(true);
    expect(turns.countRunning()).toBe(LIMIT);
  });

  it("makes a fifth request wait until a running turn ends", async () => {
    const turns = createResizeTurns(
      LIMIT,
      MAX_WAIT_MS,
      MAX_WAITING,
      PREVIEW_TURN_LIMITS,
    );
    const running = await Promise.all(
      Array.from({ length: LIMIT }, () =>
        turns.waitForTurn(makeNeverAbortingSignal()),
      ),
    );
    let fifthSettled = false;

    const fifth = turns.waitForTurn(makeNeverAbortingSignal()).then((turn) => {
      fifthSettled = true;
      return turn;
    });
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS - 1);
    expect(fifthSettled).toBe(false);
    running[0]?.release();

    expect(await fifth).toBeDefined();
    expect(turns.countRunning()).toBe(LIMIT);
  });

  it("gives up on a waiting request after ten seconds", async () => {
    const turns = createResizeTurns(
      LIMIT,
      MAX_WAIT_MS,
      MAX_WAITING,
      PREVIEW_TURN_LIMITS,
    );
    await Promise.all(
      Array.from({ length: LIMIT }, () =>
        turns.waitForTurn(makeNeverAbortingSignal()),
      ),
    );

    const fifth = turns.waitForTurn(makeNeverAbortingSignal());
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);

    expect(await fifth).toBeUndefined();
    expect(turns.countRunning()).toBe(LIMIT);
  });

  it("hands a freed turn to the oldest waiter only", async () => {
    const turns = createResizeTurns(
      1,
      MAX_WAIT_MS,
      MAX_WAITING,
      PREVIEW_TURN_LIMITS,
    );
    const first = await turns.waitForTurn(makeNeverAbortingSignal());
    const order: string[] = [];

    const second = turns.waitForTurn(makeNeverAbortingSignal()).then((turn) => {
      order.push("second");
      return turn;
    });
    void turns
      .waitForTurn(makeNeverAbortingSignal())
      .then(() => order.push("third"));
    first?.release();
    await second;
    await vi.advanceTimersByTimeAsync(0);

    expect(order).toEqual(["second"]);
  });

  it("stops waiting when the request is aborted", async () => {
    const turns = createResizeTurns(
      1,
      MAX_WAIT_MS,
      MAX_WAITING,
      PREVIEW_TURN_LIMITS,
    );
    const first = await turns.waitForTurn(makeNeverAbortingSignal());
    const controller = new AbortController();

    const waiting = turns.waitForTurn(controller.signal);
    controller.abort();
    first?.release();

    expect(await waiting).toBeUndefined();
    expect(turns.countRunning()).toBe(0);
  });

  it("grants nothing to a request already aborted", async () => {
    const turns = createResizeTurns(
      LIMIT,
      MAX_WAIT_MS,
      MAX_WAITING,
      PREVIEW_TURN_LIMITS,
    );

    const turn = await turns.waitForTurn(AbortSignal.abort());

    expect(turn).toBeUndefined();
    expect(turns.countRunning()).toBe(0);
  });

  it("frees a turn once however often it is released", async () => {
    const turns = createResizeTurns(
      2,
      MAX_WAIT_MS,
      MAX_WAITING,
      PREVIEW_TURN_LIMITS,
    );
    const first = await turns.waitForTurn(makeNeverAbortingSignal());
    await turns.waitForTurn(makeNeverAbortingSignal());

    first?.release();
    first?.release();

    expect(turns.countRunning()).toBe(1);
  });

  it("refuses at once a request past the waiting limit", async () => {
    const turns = createResizeTurns(1, MAX_WAIT_MS, 2, PREVIEW_TURN_LIMITS);
    await turns.waitForTurn(makeNeverAbortingSignal());
    const waiters = [
      turns.waitForTurn(makeNeverAbortingSignal()),
      turns.waitForTurn(makeNeverAbortingSignal()),
    ];

    const refused = await turns.waitForTurn(makeNeverAbortingSignal());

    expect(refused).toBeUndefined();
    expect(turns.countWaiting()).toBe(2);
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
    expect(await Promise.all(waiters)).toEqual([undefined, undefined]);
  });

  describe("spare turns", () => {
    const SPARE = { maxRunning: 2, maxWaiting: 3, maxWaitMs: 1000 };

    function makeTurns(maxWaiting = MAX_WAITING): ResizeTurns {
      return createResizeTurns(LIMIT, MAX_WAIT_MS, maxWaiting, SPARE);
    }

    function takeTurns(
      count: number,
      take: ResizeTurns["waitForTurn"],
    ): Promise<ResizeTurn | undefined>[] {
      return Array.from({ length: count }, () =>
        take(makeNeverAbortingSignal()),
      );
    }

    it("runs two at once and leaves the other turns to strip tiles", async () => {
      const turns = makeTurns();

      const spare = takeTurns(3, turns.waitForSpareTurn);
      await Promise.all(spare.slice(0, 2));
      const tiles = await Promise.all(takeTurns(2, turns.waitForTurn));

      expect(tiles.every((turn) => turn !== undefined)).toBe(true);
      expect(turns.countRunning()).toBe(LIMIT);
    });

    it("lets in as many strip tiles as when none runs", async () => {
      const turns = makeTurns(1);
      await Promise.all(takeTurns(2, turns.waitForSpareTurn));

      const tiles = takeTurns(LIMIT + 1, turns.waitForTurn);
      const refused = await turns.waitForTurn(makeNeverAbortingSignal());

      expect(refused).toBeUndefined();
      expect(turns.countWaiting()).toBe(3);
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
      await Promise.all(tiles);
    });

    it("gives a freed turn to a waiting strip tile first", async () => {
      const turns = makeTurns();
      const [first] = await Promise.all(takeTurns(LIMIT, turns.waitForTurn));
      const order: string[] = [];
      void turns
        .waitForSpareTurn(makeNeverAbortingSignal())
        .then(() => order.push("spare"));
      const tile = turns.waitForTurn(makeNeverAbortingSignal());
      void tile.then(() => order.push("tile"));

      first?.release();
      const tileTurn = await tile;
      await vi.advanceTimersByTimeAsync(0);
      expect(order).toEqual(["tile"]);

      tileTurn?.release();
      await vi.advanceTimersByTimeAsync(0);
      expect(order).toEqual(["tile", "spare"]);
    });

    it("gives up after its own shorter wait", async () => {
      const turns = makeTurns();
      await Promise.all(takeTurns(LIMIT, turns.waitForTurn));

      const [spare] = takeTurns(1, turns.waitForSpareTurn);
      await vi.advanceTimersByTimeAsync(SPARE.maxWaitMs);

      expect(await spare).toBeUndefined();
    });

    it("refuses at once past its own waiting limit", async () => {
      const turns = makeTurns();
      await Promise.all(takeTurns(LIMIT, turns.waitForTurn));
      const waiters = takeTurns(SPARE.maxWaiting, turns.waitForSpareTurn);

      const refused = await turns.waitForSpareTurn(makeNeverAbortingSignal());

      expect(refused).toBeUndefined();
      await vi.advanceTimersByTimeAsync(SPARE.maxWaitMs);
      await Promise.all(waiters);
    });
  });
});
