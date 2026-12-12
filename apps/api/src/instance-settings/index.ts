// A settings save as a request makes it: the saver read off the request's
// credential, the rules and the store behind `saveInstanceSetting`, a refusal
// thrown as its wire answer, and the audit row stamped. Every route that
// saves an Instance setting saves through here.
import type { Context } from "hono";
import { SettingChangeKinds, type SavedSetting } from "persistence";
import type { AuthzEnv } from "../access/types";
import {
  stampAuditEntryKey,
  stampAuditSetting,
  stampAuditTarget,
} from "../product-operations/audit";
import { resolveSaveFailureError } from "./logic/wire-failures";
import { findSaveRuleFailure, saveInstanceSetting } from "./save-setting";
import type {
  OperatorSettingSave,
  SaveSettingDeps,
  SettingSaver,
} from "./types";

const SETTING_TARGET = "instance_setting";
const ENTRY_TARGET = "instance_setting_entry";

function readSaver(c: Context<AuthzEnv>): SettingSaver {
  const session = c.get("session");
  const operatorIds = c.get("operatorIds");
  return {
    reviewerId: session.reviewerId,
    channel: session.channel,
    isOperator: operatorIds?.has(session.reviewerId) ?? false,
    signedInAt: session.createdAt,
  };
}

/** Names the setting, and the entry where the request already names one, before the save runs. */
function stampChange(c: Context<AuthzEnv>, save: OperatorSettingSave): void {
  const { change } = save;
  if (change.kind === SettingChangeKinds.SET_VALUE) {
    stampAuditSetting(c, change.key);
    stampAuditTarget(c, SETTING_TARGET);
    return;
  }
  stampAuditSetting(c, change.listKey);
  if (change.kind === SettingChangeKinds.ADD_ENTRY) {
    stampAuditTarget(c, ENTRY_TARGET);
    stampAuditEntryKey(c, change.entryKey);
    return;
  }
  stampAuditTarget(c, ENTRY_TARGET, change.entryId);
  if (save.removedEntryKey !== undefined) {
    stampAuditEntryKey(c, save.removedEntryKey);
  }
}

/**
 * Throw the refusal the save rules give this request, for a route that
 * would otherwise spend a GitHub call on a save that cannot land. The
 * setting is stamped first, as the save stamps it. The save runs the rules
 * again: this is the early answer, never the check.
 */
export function refuseDisallowedSave(
  c: Context<AuthzEnv>,
  deps: Pick<SaveSettingDeps, "now">,
  settingKey: string,
): void {
  stampAuditSetting(c, settingKey);
  const failure = findSaveRuleFailure(readSaver(c), deps.now());
  if (failure !== undefined) {
    throw resolveSaveFailureError(failure);
  }
}

/**
 * Save one change for the request's Operator, or throw the refusal's wire
 * answer. Stamped first, so a refused save's audit row names its setting too.
 */
export async function saveSettingForRequest(
  c: Context<AuthzEnv>,
  deps: SaveSettingDeps,
  save: OperatorSettingSave,
): Promise<SavedSetting> {
  stampChange(c, save);

  const saved = await saveInstanceSetting(deps, readSaver(c), save);
  if (!saved.ok) {
    throw resolveSaveFailureError(saved.error);
  }

  if (saved.value.entryId !== undefined) {
    stampAuditTarget(c, ENTRY_TARGET, saved.value.entryId);
  }
  return saved.value;
}
