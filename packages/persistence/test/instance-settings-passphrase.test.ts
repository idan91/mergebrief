// The host passphrase's lock, counted for the whole instance: wrong tries
// inside one window, the lock the last of them sets, and a correct try that
// clears the count.
import { SettingsPassphraseLimits } from "types/settings-passphrase";
import { describe, expect, it } from "vitest";
import { createInstanceSettingsStore } from "../src/stores/instance-settings";
import {
  PassphraseTryOutcomes,
  type InstanceSettingsStore,
  type PassphraseTry,
} from "../src/stores/instance-settings/types";
import { registerSharedPglite } from "./helpers";

const shared = registerSharedPglite();

const START = new Date("2026-12-10T12:00:00.000Z");
const MINUTE_MS = 60_000;
const LOCK_MS = SettingsPassphraseLimits.LOCK_MINUTES * MINUTE_MS;
const WRONG = { outcome: PassphraseTryOutcomes.WRONG } as const;
const CORRECT = { outcome: PassphraseTryOutcomes.CORRECT } as const;

function minutesAfterStart(minutes: number): Date {
  return new Date(START.getTime() + minutes * MINUTE_MS);
}

function tryWrong(store: InstanceSettingsStore, now = START) {
  return store.tryPassphrase({ now, isCorrect: () => false });
}

function tryCorrect(store: InstanceSettingsStore, now = START) {
  return store.tryPassphrase({ now, isCorrect: () => true });
}

async function tryWrongTimes(
  store: InstanceSettingsStore,
  times: number,
  now = START,
): Promise<PassphraseTry[]> {
  const answers: PassphraseTry[] = [];
  for (let index = 0; index < times; index += 1) {
    answers.push(await tryWrong(store, now));
  }
  return answers;
}

describe("instance settings store: the passphrase lock", () => {
  it("answers correct on an instance that never saw a wrong try", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    expect(await tryCorrect(store)).toEqual(CORRECT);
  });

  it("answers the fifth wrong try wrong and locks the next one", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const answers = await tryWrongTimes(
      store,
      SettingsPassphraseLimits.MAX_WRONG_TRIES,
    );
    const next = await tryCorrect(store, minutesAfterStart(1));

    expect(answers).toEqual(
      Array.from(
        { length: SettingsPassphraseLimits.MAX_WRONG_TRIES },
        () => WRONG,
      ),
    );
    expect(next).toEqual({
      outcome: PassphraseTryOutcomes.LOCKED,
      lockedUntil: new Date(START.getTime() + LOCK_MS),
    });
  });

  it("never asks whether a try is correct while saves are locked", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await tryWrongTimes(store, SettingsPassphraseLimits.MAX_WRONG_TRIES);
    let asked = 0;

    const locked = await store.tryPassphrase({
      now: minutesAfterStart(5),
      isCorrect: () => {
        asked += 1;
        return true;
      },
    });

    expect(locked.outcome).toBe(PassphraseTryOutcomes.LOCKED);
    expect(asked).toBe(0);
  });

  it("opens again when the lock ends, with the count back at zero", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await tryWrongTimes(store, SettingsPassphraseLimits.MAX_WRONG_TRIES);
    const lockEnds = new Date(START.getTime() + LOCK_MS);

    const afterLock = await tryWrongTimes(
      store,
      SettingsPassphraseLimits.MAX_WRONG_TRIES - 1,
      lockEnds,
    );
    const stillOpen = await tryCorrect(store, lockEnds);

    expect(
      afterLock.every(
        (answer) => answer.outcome === PassphraseTryOutcomes.WRONG,
      ),
    ).toBe(true);
    expect(stillOpen).toEqual(CORRECT);
  });

  it("clears the count on a correct try", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await tryWrongTimes(store, SettingsPassphraseLimits.MAX_WRONG_TRIES - 1);
    await tryCorrect(store);

    await tryWrongTimes(store, SettingsPassphraseLimits.MAX_WRONG_TRIES - 1);

    expect(await tryCorrect(store)).toEqual(CORRECT);
  });

  it("restarts the count when the window from the first wrong try ends", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await tryWrongTimes(store, SettingsPassphraseLimits.MAX_WRONG_TRIES - 1);
    const windowEnds = minutesAfterStart(SettingsPassphraseLimits.LOCK_MINUTES);

    await tryWrongTimes(
      store,
      SettingsPassphraseLimits.MAX_WRONG_TRIES - 1,
      windowEnds,
    );

    expect(await tryCorrect(store, windowEnds)).toEqual(CORRECT);
  });

  it("counts a wrong try inside the window toward the same lock", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await tryWrongTimes(store, SettingsPassphraseLimits.MAX_WRONG_TRIES - 1);
    const lastMinute = minutesAfterStart(
      SettingsPassphraseLimits.LOCK_MINUTES - 1,
    );

    await tryWrong(store, lastMinute);

    const locked = await tryCorrect(store, lastMinute);
    expect(locked).toEqual({
      outcome: PassphraseTryOutcomes.LOCKED,
      lockedUntil: new Date(lastMinute.getTime() + LOCK_MS),
    });
  });

  it("keeps one row for the whole instance", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await tryWrong(store);
    await tryCorrect(store);

    const rows = await shared.harness.raw(
      "select id from settings_passphrase_lock",
    );

    expect(rows).toEqual([{ id: true }]);
  });
});
