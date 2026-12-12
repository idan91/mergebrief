import type { AttachmentLimitsForm, InstanceConfigKeyView } from "contract";
import type { LoadedInstanceConfig } from "generators/instance-config";
import type { StoredRetention } from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import type { DailyCap } from "types/instance-settings";
import type { AllowedAccess } from "../../../instance-settings/allowed-access";
import { DEFAULT_UPDATE_CHECK_URL } from "../../../update-check/consts";
import {
  describeEnvironmentKey,
  describeKey,
  describeMovedKey,
  toAddress,
  toIdList,
  toOptional,
  toScalar,
  type KeyContext,
} from "./values";

type LoadedInstancePolicy = LoadedInstanceConfig["policy"];

/** Overview: the daily cap and the update check's switch, from the Instance settings, and the release check's address from the file. */
export function describeOverviewKeys(
  context: KeyContext,
  policy: LoadedInstancePolicy,
  stored: { readonly dailyCap: DailyCap; readonly updateCheckEnabled: boolean },
): readonly InstanceConfigKeyView[] {
  return [
    describeMovedKey(
      context,
      InstanceConfigKeys.DAILY_CAP,
      "spend.maxGenerationsPerDay",
      toScalar(stored.dailyCap),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.UPDATE_CHECK,
      "updateCheck.enabled",
      toScalar(stored.updateCheckEnabled),
    ),
    describeKey(
      context,
      InstanceConfigKeys.UPDATE_CHECK_URL,
      "updateCheck.url",
      toAddress(policy.updateCheck.url ?? DEFAULT_UPDATE_CHECK_URL),
    ),
  ];
}

/**
 * Access: the Operators from the file, who besides them may sign in, from the
 * Instance settings, and whether the environment sets a host passphrase. The
 * passphrase is on or off, never its value.
 */
export function describeAccessKeys(
  context: KeyContext,
  policy: LoadedInstancePolicy,
  allowed: AllowedAccess,
  hasSettingsPassphrase: boolean,
): readonly InstanceConfigKeyView[] {
  return [
    describeKey(
      context,
      InstanceConfigKeys.OPERATORS,
      "operators",
      toIdList(policy.operatorIds),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.ALLOWED_USERS,
      "allowed.users",
      toIdList(allowed.users),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.ALLOWED_ACCOUNTS,
      "allowed.accounts",
      toIdList(allowed.accounts),
    ),
    describeEnvironmentKey(
      InstanceConfigKeys.SETTINGS_PASSPHRASE,
      toScalar(hasSettingsPassphrase),
    ),
  ];
}

/** Data: the attachment limits and how long rows are kept (no days keeps them forever), from the Instance settings, and whether private writes are recorded, from the file. */
export function describeDataKeys(
  context: KeyContext,
  policy: LoadedInstancePolicy,
  stored: {
    readonly attachmentLimits: AttachmentLimitsForm;
    readonly retention: StoredRetention;
  },
): readonly InstanceConfigKeyView[] {
  const { attachmentLimits, retention } = stored;
  return [
    describeMovedKey(
      context,
      InstanceConfigKeys.ATTACHMENT_FILES,
      "attachments.quotaFiles",
      toScalar(attachmentLimits.quotaFiles),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.ATTACHMENT_MEGABYTES,
      "attachments.quotaMb",
      toScalar(attachmentLimits.quotaMb),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.ATTACHMENT_WINDOW,
      "attachments.quotaWindowMinutes",
      toScalar(attachmentLimits.quotaWindowMinutes),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.MEDIA_MAX_MEGABYTES,
      "attachments.mediaMaxMb",
      toScalar(attachmentLimits.mediaMaxMb),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.PULL_REQUEST_RETENTION,
      "retention.pullRequestDays",
      toOptional(retention.pullRequestDays ?? undefined, toScalar),
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.AUDIT_RETENTION,
      "retention.auditDays",
      toOptional(retention.auditDays ?? undefined, toScalar),
    ),
    describeKey(
      context,
      InstanceConfigKeys.AUDIT_PRIVATE_WRITES,
      "audit.privateWrites",
      toScalar(policy.audit.privateWrites),
    ),
  ];
}
