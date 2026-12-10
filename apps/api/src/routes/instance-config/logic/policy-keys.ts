import type { InstanceConfigKeyView } from "contract";
import type { LoadedInstanceConfig } from "generators/instance-config";
import { InstanceConfigKeys } from "types/instance-config";
import type { DailyCap } from "types/instance-settings";
import {
  DEFAULT_MEDIA_MAX_MB,
  DEFAULT_UPLOAD_QUOTA_FILES,
  DEFAULT_UPLOAD_QUOTA_MB,
  DEFAULT_UPLOAD_QUOTA_WINDOW_MINUTES,
} from "../../repos/pr/attachments/consts";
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
type RetentionPolicy = LoadedInstanceConfig["config"]["retention"];

/** Overview: the daily cap, from the Instance settings, and the release check. */
export function describeOverviewKeys(
  context: KeyContext,
  policy: LoadedInstancePolicy,
  dailyCap: DailyCap,
): readonly InstanceConfigKeyView[] {
  const updateCheck = policy.updateCheck;
  return [
    describeMovedKey(
      context,
      InstanceConfigKeys.DAILY_CAP,
      "spend.maxGenerationsPerDay",
      toScalar(dailyCap),
    ),
    describeKey(
      context,
      InstanceConfigKeys.UPDATE_CHECK,
      "updateCheck.enabled",
      toScalar(updateCheck.enabled),
    ),
    describeKey(
      context,
      InstanceConfigKeys.UPDATE_CHECK_URL,
      "updateCheck.url",
      toAddress(updateCheck.url ?? DEFAULT_UPDATE_CHECK_URL),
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

/** Data: attachment limits, how long rows are kept (no days keeps them forever), and whether private writes are recorded. */
export function describeDataKeys(
  context: KeyContext,
  policy: LoadedInstancePolicy,
  retention: RetentionPolicy,
): readonly InstanceConfigKeyView[] {
  const attachments = policy.attachments;
  return [
    describeKey(
      context,
      InstanceConfigKeys.ATTACHMENT_FILES,
      "attachments.quotaFiles",
      toScalar(attachments.quotaFiles ?? DEFAULT_UPLOAD_QUOTA_FILES),
    ),
    describeKey(
      context,
      InstanceConfigKeys.ATTACHMENT_MEGABYTES,
      "attachments.quotaMb",
      toScalar(attachments.quotaMb ?? DEFAULT_UPLOAD_QUOTA_MB),
    ),
    describeKey(
      context,
      InstanceConfigKeys.ATTACHMENT_WINDOW,
      "attachments.quotaWindowMinutes",
      toScalar(
        attachments.quotaWindowMinutes ?? DEFAULT_UPLOAD_QUOTA_WINDOW_MINUTES,
      ),
    ),
    describeKey(
      context,
      InstanceConfigKeys.MEDIA_MAX_MEGABYTES,
      "attachments.mediaMaxMb",
      toScalar(attachments.mediaMaxMb ?? DEFAULT_MEDIA_MAX_MB),
    ),
    describeKey(
      context,
      InstanceConfigKeys.PULL_REQUEST_RETENTION,
      "retention.pullRequestDays",
      toOptional(retention.pullRequestDays ?? undefined, toScalar),
    ),
    describeKey(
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
