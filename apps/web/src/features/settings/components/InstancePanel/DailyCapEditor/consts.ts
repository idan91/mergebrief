import {
  InstanceConfigKeys,
  SettingsPassphraseLimits,
  type DailyCap,
} from "types";

import { toKnobConfigValue } from "../knob-save/utils";
import type { ValueCodec, ValueSaveCopy } from "../value-save/types";
import { buildKeyCodec } from "../value-save/utils";
import {
  parseCapDraft,
  readSavedCap,
  toCapDraft,
  type CapDraft,
} from "./utils";

export const DAILY_CAP_CODEC: ValueCodec<CapDraft, DailyCap> = buildKeyCodec({
  configKey: InstanceConfigKeys.DAILY_CAP,
  readEntry: readSavedCap,
  toConfigValue: toKnobConfigValue,
  toDraft: toCapDraft,
  parseDraft: parseCapDraft,
});

export const DAILY_CAP_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.daily-cap-invalid" },
  passphraseLocked: {
    key: "instance.dailyCap.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
};
