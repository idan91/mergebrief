// The rules every Instance settings save follows, in the order they answer:
// a browser session, an Operator, a GitHub sign-in within the last 15
// minutes, then, for a loosening save on an instance with a host passphrase,
// the passphrase, and last the store's own stale check. A refusal stores
// nothing, so a request on an old sign-in cannot stage a change for the next
// one to apply, and never reaches the passphrase, so it cannot count a try.
import { SAVE_SIGN_IN_MAX_AGE_MS } from "contract";
import { PassphraseTryOutcomes } from "persistence";
import { SaveEffects, type SaveEffect } from "types/instance-settings";
import { AuthChannels } from "../routes/auth/session/types";
import type { SettingsPassphrase } from "./settings-passphrase";
import {
  SaveRuleFailures,
  type OperatorSettingSave,
  type OperatorSettingsSave,
  type PassphraseRule,
  type PassphraseTryResult,
  type SaveRuleFailure,
  type SaveSettingDeps,
  type SaveSettingResult,
  type SaveSettingsResult,
  type SettingSaver,
} from "./types";

/** The first rule that refuses this saver now; `undefined` when none does. */
export function findSaveRuleFailure(
  saver: SettingSaver,
  now: Date,
): SaveRuleFailure | undefined {
  if (saver.channel !== AuthChannels.COOKIE) {
    return SaveRuleFailures.API_TOKEN;
  }
  if (!saver.isOperator) {
    return SaveRuleFailures.NOT_OPERATOR;
  }
  const signInAgeMs = now.getTime() - saver.signedInAt.getTime();
  if (signInAgeMs > SAVE_SIGN_IN_MAX_AGE_MS) {
    return SaveRuleFailures.SIGN_IN_TOO_OLD;
  }
  return undefined;
}

/** Every rule in order, the passphrase last and only where the save needs it. */
export async function findSaveRefusal(
  deps: Pick<SaveSettingDeps, "now" | "passphrase">,
  saver: SettingSaver,
  effect: SaveEffect,
  passphraseRule: PassphraseRule,
): Promise<SaveRuleFailure | undefined> {
  const ruleFailure = findSaveRuleFailure(saver, deps.now());
  if (ruleFailure !== undefined) {
    return ruleFailure;
  }
  if (effect !== SaveEffects.LOOSENING || deps.passphrase === undefined) {
    return undefined;
  }
  return passphraseRule(deps.passphrase);
}

/**
 * One try of `offered` against the host passphrase, counted for the whole
 * instance. No passphrase offered is no try: it answers required and counts
 * nothing.
 */
export async function trySettingsPassphrase(
  deps: Pick<SaveSettingDeps, "store" | "now">,
  passphrase: SettingsPassphrase,
  offered: string | undefined,
): Promise<PassphraseTryResult> {
  if (offered === undefined) {
    return {
      ok: false,
      error: { failure: SaveRuleFailures.PASSPHRASE_REQUIRED },
    };
  }

  const tried = await deps.store.tryPassphrase({
    now: deps.now(),
    isCorrect: () => passphrase.matches(offered),
  });
  if (tried.outcome === PassphraseTryOutcomes.CORRECT) {
    return { ok: true, value: undefined };
  }
  if (tried.outcome === PassphraseTryOutcomes.WRONG) {
    return { ok: false, error: { failure: SaveRuleFailures.PASSPHRASE_WRONG } };
  }
  return {
    ok: false,
    error: {
      failure: SaveRuleFailures.PASSPHRASE_LOCKED,
      lockedUntil: tried.lockedUntil,
    },
  };
}

export async function saveInstanceSetting(
  deps: SaveSettingDeps,
  saver: SettingSaver,
  save: OperatorSettingSave,
  passphraseRule: PassphraseRule,
): Promise<SaveSettingResult> {
  const refusal = await findSaveRefusal(
    deps,
    saver,
    save.effect,
    passphraseRule,
  );
  if (refusal !== undefined) {
    return { ok: false, error: refusal };
  }

  return deps.store.save({
    change: save.change,
    readRevision: save.readRevision,
    savedBy: saver.reviewerId,
  });
}

/** Several changes saved as one, after the same rules a single change follows. */
export async function saveInstanceSettings(
  deps: SaveSettingDeps,
  saver: SettingSaver,
  save: OperatorSettingsSave,
  passphraseRule: PassphraseRule,
): Promise<SaveSettingsResult> {
  const refusal = await findSaveRefusal(
    deps,
    saver,
    save.effect,
    passphraseRule,
  );
  if (refusal !== undefined) {
    return { ok: false, error: refusal };
  }

  return deps.store.saveChanges({
    changes: save.changes,
    readRevision: save.readRevision,
    savedBy: saver.reviewerId,
  });
}
