// A settings save as a request makes it: the saver read off the request's
// credential, the rules and the store behind `saveInstanceSetting`, a refusal
// thrown as its wire answer, and the audit row stamped. Every route that
// saves an Instance setting saves through here.
import { SETTINGS_PASSPHRASE_HEADER, decodeSettingsPassphrase } from "contract";
import type { Context } from "hono";
import {
  SettingChangeKinds,
  type SavedSetting,
  type SavedSettings,
} from "persistence";
import type { SaveEffect } from "types/instance-settings";
import type { AuthzEnv } from "../access/types";
import {
  stampAuditEntryKey,
  stampAuditSetting,
  stampAuditTarget,
  stampAuditValueChange,
} from "../product-operations/audit";
import { RETRY_AFTER_HEADER } from "../shared-errors/consts";
import { resolveSaveFailureError } from "./logic/wire-failures";
import {
  findSaveRefusal,
  saveInstanceSetting,
  saveInstanceSettings,
  trySettingsPassphrase,
} from "./save-setting";
import {
  SaveRuleFailures,
  type OperatorSettingSave,
  type OperatorSettingsSave,
  type PassphraseRule,
  type SaveSettingDeps,
  type SettingSaver,
} from "./types";

const SETTING_TARGET = "instance_setting";
const ENTRY_TARGET = "instance_setting_entry";
const MS_PER_SECOND = 1000;
const MIN_RETRY_AFTER_SECONDS = 1;

/**
 * The requests whose passphrase try came back correct. Module-private and
 * keyed on the request itself, so only a try can enter one, a request tries
 * at most once whichever of the early refusal and the save asks first, and a
 * later request starts with no entry.
 */
const passphraseClearedRequests = new WeakSet<Request>();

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

function computeRetryAfterSeconds(lockedUntil: Date, now: Date): number {
  const remainingMs = lockedUntil.getTime() - now.getTime();
  return Math.max(
    MIN_RETRY_AFTER_SECONDS,
    Math.ceil(remainingMs / MS_PER_SECOND),
  );
}

/** The passphrase rule for this request: reads its header only when asked. */
function createPassphraseRule(
  c: Context<AuthzEnv>,
  deps: Pick<SaveSettingDeps, "store" | "now">,
): PassphraseRule {
  return async (passphrase) => {
    if (passphraseClearedRequests.has(c.req.raw)) {
      return undefined;
    }
    const offered = decodeSettingsPassphrase(
      c.req.header(SETTINGS_PASSPHRASE_HEADER),
    );
    const tried = await trySettingsPassphrase(deps, passphrase, offered);
    if (tried.ok) {
      passphraseClearedRequests.add(c.req.raw);
      return undefined;
    }

    const refusal = tried.error;
    if (refusal.failure === SaveRuleFailures.PASSPHRASE_LOCKED) {
      const seconds = computeRetryAfterSeconds(refusal.lockedUntil, deps.now());
      c.header(RETRY_AFTER_HEADER, String(seconds));
    }
    return refusal.failure;
  };
}

/** Names the setting, and the entry where the request already names one, before the save runs. */
function stampChange(c: Context<AuthzEnv>, save: OperatorSettingSave): void {
  const { change } = save;
  if (change.kind === SettingChangeKinds.SET_VALUE) {
    stampAuditSetting(c, change.key);
    stampAuditTarget(c, SETTING_TARGET);
    if (save.valueChange !== undefined) {
      stampAuditValueChange(c, save.valueChange);
    }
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
 * setting is stamped first, as the save stamps it. A loosening save's
 * passphrase is tried here, so a wrong one costs no GitHub call; the save
 * runs every rule again and does not try the passphrase a second time.
 */
export async function refuseDisallowedSave(
  c: Context<AuthzEnv>,
  deps: SaveSettingDeps,
  settingKey: string,
  effect: SaveEffect,
): Promise<void> {
  stampAuditSetting(c, settingKey);
  const refusal = await findSaveRefusal(
    deps,
    readSaver(c),
    effect,
    createPassphraseRule(c, deps),
  );
  if (refusal !== undefined) {
    throw resolveSaveFailureError(refusal);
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

  const saved = await saveInstanceSetting(
    deps,
    readSaver(c),
    save,
    createPassphraseRule(c, deps),
  );
  if (!saved.ok) {
    throw resolveSaveFailureError(saved.error);
  }

  if (saved.value.entryId !== undefined) {
    stampAuditTarget(c, ENTRY_TARGET, saved.value.entryId);
  }
  return saved.value;
}

/**
 * Save a form's changes as one for the request's Operator, or throw the
 * refusal's wire answer. Stamped first with the form's name, or the list
 * entry it replaces, so a refused save's audit row names it too.
 */
export async function saveSettingsForRequest(
  c: Context<AuthzEnv>,
  deps: SaveSettingDeps,
  save: OperatorSettingsSave,
): Promise<SavedSettings> {
  stampAuditSetting(c, save.setting);
  if (save.replacedEntry === undefined) {
    stampAuditTarget(c, SETTING_TARGET);
  } else {
    stampAuditTarget(c, ENTRY_TARGET, save.replacedEntry.entryId);
    stampAuditEntryKey(c, save.replacedEntry.entryKey);
  }
  if (save.valueChange !== undefined) {
    stampAuditValueChange(c, save.valueChange);
  }

  const saved = await saveInstanceSettings(
    deps,
    readSaver(c),
    save,
    createPassphraseRule(c, deps),
  );
  if (!saved.ok) {
    throw resolveSaveFailureError(saved.error);
  }
  return saved.value;
}
