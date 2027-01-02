import { InstanceConfigKeys } from "types";

import { keepDraft, takeChoice, toKnobConfigValue } from "../knob-save/utils";
import type { ValueCodec, ValueSaveCopy } from "../value-save/types";
import { buildKeyCodec } from "../value-save/utils";
import { readSavedUpdateCheck } from "./utils";

export const UPDATE_CHECK_CODEC: ValueCodec<boolean, boolean> = buildKeyCodec({
  configKey: InstanceConfigKeys.UPDATE_CHECK,
  readEntry: readSavedUpdateCheck,
  toConfigValue: toKnobConfigValue,
  toDraft: keepDraft,
  parseDraft: takeChoice,
});

export const UPDATE_CHECK_COPY: ValueSaveCopy = {
  invalid: { key: "instance.updateCheck.problem.invalid" },
};
