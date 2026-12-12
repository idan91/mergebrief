// The rules every Instance settings save follows, over a real store: who may
// save, how old the sign-in may be, and that a refusal stores nothing.
import { SettingChangeKinds, SettingSaveFailures } from "persistence";
import { createInstanceSettingsStore } from "persistence";
import { describe, expect, it } from "vitest";
import { brandReviewerId } from "../../test/fixtures";
import { registerSharedPglite } from "../../test/shared-pglite";
import { AuthChannels } from "../routes/auth/session/types";
import { saveInstanceSetting } from "./save-setting";
import { SaveRuleFailures, type SettingSaver } from "./types";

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
} as const;

function makeDeps() {
  const store = createInstanceSettingsStore(harness.handle);
  return { store, now: () => NOW };
}

describe("saveInstanceSetting", () => {
  it("saves for an Operator who signed in a minute ago", async () => {
    const deps = makeDeps();

    const saved = await saveInstanceSetting(deps, makeSaver(), RAISE_CAP);

    expect(saved).toEqual({ ok: true, value: { revision: 1n } });
    expect((await deps.store.read()).settings.get(DAILY_CAP)).toBe(90);
  });

  it("saves on a sign-in exactly 15 minutes old", async () => {
    const deps = makeDeps();
    const saver = makeSaver({ signedInAt: minutesAgo(15) });

    const saved = await saveInstanceSetting(deps, saver, RAISE_CAP);

    expect(saved.ok).toBe(true);
  });

  it("refuses a sign-in older than 15 minutes and keeps nothing", async () => {
    const deps = makeDeps();
    const saver = makeSaver({
      signedInAt: new Date(minutesAgo(15).getTime() - 1),
    });

    const refused = await saveInstanceSetting(deps, saver, RAISE_CAP);

    expect(refused).toEqual({
      ok: false,
      error: SaveRuleFailures.SIGN_IN_TOO_OLD,
    });
    expect((await deps.store.read()).revision).toBe(0n);
  });

  it("refuses an API token however recently it was minted", async () => {
    const deps = makeDeps();
    const saver = makeSaver({ channel: AuthChannels.BEARER });

    const refused = await saveInstanceSetting(deps, saver, RAISE_CAP);

    expect(refused).toEqual({ ok: false, error: SaveRuleFailures.API_TOKEN });
    expect((await deps.store.read()).revision).toBe(0n);
  });

  it("refuses someone the instance does not name as an Operator", async () => {
    const deps = makeDeps();
    const saver = makeSaver({ isOperator: false });

    const refused = await saveInstanceSetting(deps, saver, RAISE_CAP);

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

    const refused = await saveInstanceSetting(makeDeps(), saver, RAISE_CAP);

    expect(refused).toEqual({ ok: false, error: SaveRuleFailures.API_TOKEN });
  });

  it("hands back the store's refusal of a stale save", async () => {
    const deps = makeDeps();
    await saveInstanceSetting(deps, makeSaver(), RAISE_CAP);

    const stale = await saveInstanceSetting(deps, makeSaver(), RAISE_CAP);

    expect(stale).toEqual({ ok: false, error: SettingSaveFailures.STALE });
  });
});
