import {
  InstanceConfigKeys,
  SettingsPassphraseLimits,
  type DailyCap,
} from "types";

import type { ValueCodec, ValueSaveCopy } from "../value-save/types";
import {
  parseCapDraft,
  readSavedCap,
  toCapConfigValue,
  toCapDraft,
  type CapDraft,
} from "./utils";

export const DAILY_CAP_CODEC: ValueCodec<CapDraft, DailyCap> = {
  configKey: InstanceConfigKeys.DAILY_CAP,
  readEntry: readSavedCap,
  toConfigValue: toCapConfigValue,
  toDraft: toCapDraft,
  parseDraft: parseCapDraft,
};

export const DAILY_CAP_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.daily-cap-invalid" },
  passphraseLocked: {
    key: "instance.dailyCap.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
};
