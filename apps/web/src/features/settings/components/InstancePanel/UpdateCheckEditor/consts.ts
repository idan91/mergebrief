import { InstanceConfigKeys } from "types";

import type { ValueCodec, ValueSaveCopy } from "../value-save/types";
import { buildKeyCodec } from "../value-save/utils";
import {
  parseUpdateCheckDraft,
  readSavedUpdateCheck,
  toUpdateCheckConfigValue,
} from "./utils";

export const UPDATE_CHECK_CODEC: ValueCodec<boolean, boolean> = buildKeyCodec({
  configKey: InstanceConfigKeys.UPDATE_CHECK,
  readEntry: readSavedUpdateCheck,
  toConfigValue: toUpdateCheckConfigValue,
  toDraft: (enabled: boolean) => enabled,
  parseDraft: parseUpdateCheckDraft,
});

export const UPDATE_CHECK_COPY: ValueSaveCopy = {
  invalid: { key: "instance.updateCheck.problem.invalid" },
};
