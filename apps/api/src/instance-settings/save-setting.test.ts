// The rules every Instance settings save follows, over a real store: who may
// save, how old the sign-in may be, the host passphrase a loosening save
// needs, and that a refusal stores nothing.
import {
  createInstanceSettingsStore,
  SettingChangeKinds,
  SettingSaveFailures,
} from "persistence";
import { SaveEffects, SettingsPassphraseLimits } from "types";
import { describe, expect, it } from "vitest";
import { brandReviewerId } from "../../test/fixtures";
import { registerSharedPglite } from "../../test/shared-pglite";
import { AuthChannels } from "../routes/auth/session/types";
import { saveInstanceSetting, trySettingsPassphrase } from "./save-setting";
import { createSettingsPassphrase } from "./settings-passphrase";
import {
  SaveRuleFailures,
  type PassphraseRule,
  type SaveRuleFailure,
  type SettingSaver,
} from "./types";

const harness = registerSharedPglite();

const NOW = new Date("2026-12-10T12:00:00.000Z");
const MINUTE_MS = 60_000;
const DAILY_CAP = "daily-cap";

function minutesAgo(minutes: number): Date {
  return new Date(NOW.getTime() - minutes * MINUTE_MS);
}

/** An Operator on a browser session that signed in a minute ago. */
function makeSaver(overrides: Partial<SettingSaver> = {}): SettingSaver {
  return {
    reviewerId: brandReviewerId(777001n),
    channel: AuthChannels.COOKIE,
    isOperator: true,
    signedInAt: minutesAgo(1),
    ...overrides,
  };
}

const RAISE_CAP = {
  change: { kind: SettingChangeKinds.SET_VALUE, key: DAILY_CAP, value: 90 },
  readRevision: 0n,
  effect: SaveEffects.LOOSENING,
} as const;

const LOWER_CAP = { ...RAISE_CAP, effect: SaveEffects.TIGHTENING } as const;

const PASSPHRASE = "correct horse battery";

function makeDeps() {
  const store = createInstanceSettingsStore(harness.handle);
  return { store, now: () => NOW };
}

function makeGuardedDeps() {
  return { ...makeDeps(), passphrase: createSettingsPassphrase(PASSPHRASE) };
}

/** A passphrase rule that must never run: the save under test needs none. */
const unaskedRule: PassphraseRule = () => {
  throw new Error("the passphrase rule ran for a save that needs none");
};

/** A passphrase rule answering `answer`, counting how often it ran. */
function stubPassphraseRule(answer: SaveRuleFailure | undefined) {
  const counter = { runs: 0 };
  const rule: PassphraseRule = async () => {
    counter.runs += 1;
    return answer;
  };
  return { rule, counter };
}

describe("saveInstanceSetting", () => {
  it("saves for an Operator who signed in a minute ago", async () => {
    const deps = makeDeps();

    const saved = await saveInstanceSetting(
      deps,
      makeSaver(),
      RAISE_CAP,
      unaskedRule,
    );

    expect(saved).toEqual({ ok: true, value: { revision: 1n } });
    expect((await deps.store.read()).settings.get(DAILY_CAP)).toBe(90);
  });

  it("saves on a sign-in exactly 15 minutes old", async () => {
    const deps = makeDeps();
    const saver = makeSaver({ signedInAt: minutesAgo(15) });

    const saved = await saveInstanceSetting(
      deps,
      saver,
      RAISE_CAP,
      unaskedRule,
    );

    expect(saved.ok).toBe(true);
  });

  it("refuses a sign-in older than 15 minutes and keeps nothing", async () => {
    const deps = makeDeps();
    const saver = makeSaver({
      signedInAt: new Date(minutesAgo(15).getTime() - 1),
    });

    const refused = await saveInstanceSetting(
      deps,
      saver,
      RAISE_CAP,
      unaskedRule,
    );

    expect(refused).toEqual({
      ok: false,
      error: SaveRuleFailures.SIGN_IN_TOO_OLD,
    });
    expect((await deps.store.read()).revision).toBe(0n);
  });

  it("refuses an API token however recently it was minted", async () => {
    const deps = makeDeps();
    const saver = makeSaver({ channel: AuthChannels.BEARER });

    const refused = await saveInstanceSetting(
      deps,
      saver,
      RAISE_CAP,
      unaskedRule,
    );

    expect(refused).toEqual({ ok: false, error: SaveRuleFailures.API_TOKEN });
    expect((await deps.store.read()).revision).toBe(0n);
  });

  it("refuses someone the instance does not name as an Operator", async () => {
    const deps = makeDeps();
    const saver = makeSaver({ isOperator: false });

    const refused = await saveInstanceSetting(
      deps,
      saver,
      RAISE_CAP,
      unaskedRule,
    );

    expect(refused).toEqual({
      ok: false,
      error: SaveRuleFailures.NOT_OPERATOR,
    });
    expect((await deps.store.read()).revision).toBe(0n);
  });

  it("refuses an API token before the Operator list or the sign-in", async () => {
    const saver = makeSaver({
      channel: AuthChannels.BEARER,
      isOperator: false,
      signedInAt: minutesAgo(600),
    });

    const refused = await saveInstanceSetting(
      makeDeps(),
      saver,
      RAISE_CAP,
      unaskedRule,
    );

    expect(refused).toEqual({ ok: false, error: SaveRuleFailures.API_TOKEN });
  });

  it("hands back the store's refusal of a stale save", async () => {
    const deps = makeDeps();
    await saveInstanceSetting(deps, makeSaver(), RAISE_CAP, unaskedRule);

    const stale = await saveInstanceSetting(
      deps,
      makeSaver(),
      RAISE_CAP,
      unaskedRule,
    );

    expect(stale).toEqual({ ok: false, error: SettingSaveFailures.STALE });
  });

  it("refuses a loosening save the passphrase rule refuses", async () => {
    const deps = makeGuardedDeps();
    const { rule } = stubPassphraseRule(SaveRuleFailures.PASSPHRASE_WRONG);

    const refused = await saveInstanceSetting(
      deps,
      makeSaver(),
      RAISE_CAP,
      rule,
    );

    expect(refused).toEqual({
      ok: false,
      error: SaveRuleFailures.PASSPHRASE_WRONG,
    });
    expect((await deps.store.read()).revision).toBe(0n);
  });

  it("saves a loosening change the passphrase rule clears", async () => {
    const deps = makeGuardedDeps();
    const { rule, counter } = stubPassphraseRule(undefined);

    const saved = await saveInstanceSetting(deps, makeSaver(), RAISE_CAP, rule);

    expect(saved.ok).toBe(true);
    expect(counter.runs).toBe(1);
  });

  it("never asks a tightening save for the passphrase", async () => {
    const saved = await saveInstanceSetting(
      makeGuardedDeps(),
      makeSaver(),
      LOWER_CAP,
      unaskedRule,
    );

    expect(saved.ok).toBe(true);
  });

  it("asks no save for a passphrase on an instance without one", async () => {
    const saved = await saveInstanceSetting(
      makeDeps(),
      makeSaver(),
      RAISE_CAP,
      unaskedRule,
    );

    expect(saved.ok).toBe(true);
  });

  it("refuses an old sign-in before the passphrase rule runs", async () => {
    const saver = makeSaver({ signedInAt: minutesAgo(16) });
    const { rule, counter } = stubPassphraseRule(undefined);

    const refused = await saveInstanceSetting(
      makeGuardedDeps(),
      saver,
      RAISE_CAP,
      rule,
    );

    expect(refused).toEqual({
      ok: false,
      error: SaveRuleFailures.SIGN_IN_TOO_OLD,
    });
    expect(counter.runs).toBe(0);
  });
});

describe("trySettingsPassphrase", () => {
  const passphrase = createSettingsPassphrase(PASSPHRASE);

  function tryOffered(offered: string | undefined) {
    return trySettingsPassphrase(makeDeps(), passphrase, offered);
  }

  it("clears the passphrase as set", async () => {
    expect(await tryOffered(PASSPHRASE)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it("answers wrong for any other passphrase", async () => {
    expect(await tryOffered(`${PASSPHRASE} `)).toEqual({
      ok: false,
      error: { failure: SaveRuleFailures.PASSPHRASE_WRONG },
    });
  });

  it("answers required without counting a try", async () => {
    for (
      let index = 0;
      index < SettingsPassphraseLimits.MAX_WRONG_TRIES;
      index += 1
    ) {
      expect(await tryOffered(undefined)).toEqual({
        ok: false,
        error: { failure: SaveRuleFailures.PASSPHRASE_REQUIRED },
      });
    }

    expect((await tryOffered(PASSPHRASE)).ok).toBe(true);
  });

  it("answers locked, with when the lock ends, after the last wrong try", async () => {
    for (
      let index = 0;
      index < SettingsPassphraseLimits.MAX_WRONG_TRIES;
      index += 1
    ) {
      await tryOffered("guess");
    }

    expect(await tryOffered(PASSPHRASE)).toEqual({
      ok: false,
      error: {
        failure: SaveRuleFailures.PASSPHRASE_LOCKED,
        lockedUntil: new Date(
          NOW.getTime() + SettingsPassphraseLimits.LOCK_MINUTES * MINUTE_MS,
        ),
      },
    });
  });
});
