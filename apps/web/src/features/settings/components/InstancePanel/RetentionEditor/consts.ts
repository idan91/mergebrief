import { ApiErrorCodes, ProductActionIds } from "contract";
import {
  InstanceConfigKeys,
  RetentionCeilingDays,
  RetentionFloorDays,
  SettingsPassphraseLimits,
} from "types";

import type { ValueSaveCopy } from "../value-save/types";
import type { RetentionSpec } from "./types";

/** The menu's value for keep forever; every other value is a whole number of days. */
export const FOREVER_OPTION = "forever";

export const PULL_REQUEST_RETENTION_SPEC: RetentionSpec = {
  configKey: InstanceConfigKeys.PULL_REQUEST_RETENTION,
  actionId: ProductActionIds.SET_PULL_REQUEST_RETENTION,
  floorDays: RetentionFloorDays.PULL_REQUEST,
  ceilingDays: RetentionCeilingDays.PULL_REQUEST,
  presetDays: [7, 30, 90, 180, 365],
  labelKey: "instance.retention.pullRequests.label",
  hintKey: "instance.retention.pullRequests.hint",
  erasesKey: "instance.retention.pullRequests.erases",
};

export const AUDIT_RETENTION_SPEC: RetentionSpec = {
  configKey: InstanceConfigKeys.AUDIT_RETENTION,
  actionId: ProductActionIds.SET_AUDIT_RETENTION,
  floorDays: RetentionFloorDays.AUDIT,
  ceilingDays: RetentionCeilingDays.AUDIT,
  presetDays: [30, 90, 180, 365, 730],
  labelKey: "instance.retention.audit.label",
  hintKey: "instance.retention.audit.hint",
  erasesKey: "instance.retention.audit.erases",
};

const RETENTION_INVALID = {
  key: "pulls.briefError.retention-days-invalid",
} as const;

export const RETENTION_COPY: ValueSaveCopy = {
  invalid: RETENTION_INVALID,
  refusals: { [ApiErrorCodes.RETENTION_DAYS_INVALID]: RETENTION_INVALID },
  passphraseLocked: {
    key: "instance.retention.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
};
