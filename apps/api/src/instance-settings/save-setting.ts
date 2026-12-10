// The rules every Instance settings save follows, in the order they answer:
// a browser session, an Operator, a GitHub sign-in within the last 15
// minutes, then the store's own stale check. A refusal stores nothing, so a
// request on an old sign-in cannot stage a change for the next one to apply.
import { SAVE_SIGN_IN_MAX_AGE_MS } from "contract";
import { AuthChannels } from "../routes/auth/session/types";
import {
  SaveRuleFailures,
  type OperatorSettingSave,
  type SaveRuleFailure,
  type SaveSettingDeps,
  type SaveSettingResult,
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

export async function saveInstanceSetting(
  deps: SaveSettingDeps,
  saver: SettingSaver,
  save: OperatorSettingSave,
): Promise<SaveSettingResult> {
  const ruleFailure = findSaveRuleFailure(saver, deps.now());
  if (ruleFailure !== undefined) {
    return { ok: false, error: ruleFailure };
  }

  return deps.store.save({
    change: save.change,
    readRevision: save.readRevision,
    savedBy: saver.reviewerId,
  });
}
