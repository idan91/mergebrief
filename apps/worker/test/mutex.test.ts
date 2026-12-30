import { describe, expect, it } from "vitest";
import { createMutex, raceAbort } from "../src/mutex";

const NEVER_ABORTS = new AbortController().signal;

describe("createMutex", () => {
  it("lets one holder in at a time, in call order", async () => {
    const mutex = createMutex();
    const entered: string[] = [];
    const releaseFirst = await mutex.lock(NEVER_ABORTS);
    const second = mutex.lock(NEVER_ABORTS).then((release) => {
      entered.push("second");
      return release;
    });
    const third = mutex.lock(NEVER_ABORTS).then(() => entered.push("third"));

    expect(entered).toEqual([]);
    releaseFirst();
    const releaseSecond = await second;
    expect(entered).toEqual(["second"]);
    releaseSecond();
    await third;

    expect(entered).toEqual(["second", "third"]);
  });

  it("rejects an aborted waiter at once and passes its turn on", async () => {
    const mutex = createMutex();
    const releaseFirst = await mutex.lock(NEVER_ABORTS);
    const waiter = new AbortController();
    const aborted = mutex.lock(waiter.signal);
    const next = mutex.lock(NEVER_ABORTS);

    waiter.abort(new Error("superseded"));
    await expect(aborted).rejects.toThrow("superseded");
    releaseFirst();

    expect(await next).toBeTypeOf("function");
  });
});

describe("raceAbort", () => {
  it("settles as the work does", async () => {
    await expect(raceAbort(Promise.resolve(1), NEVER_ABORTS)).resolves.toBe(1);
    await expect(
      raceAbort(Promise.reject(new Error("refused")), NEVER_ABORTS),
    ).rejects.toThrow("refused");
  });

  it("rejects with the signal's reason while the work is still open", async () => {
    const stop = new AbortController();
    const open = Promise.withResolvers<void>();
    const raced = raceAbort(open.promise, stop.signal);

    stop.abort(new Error("shutdown"));

    await expect(raced).rejects.toThrow("shutdown");
  });

  it("rejects on a signal that aborted before the call", async () => {
    const reason = new Error("claim lost");
    const open = Promise.withResolvers<void>();

    await expect(
      raceAbort(open.promise, AbortSignal.abort(reason)),
    ).rejects.toBe(reason);
    await expect(createMutex().lock(AbortSignal.abort(reason))).rejects.toBe(
      reason,
    );
  });
});
