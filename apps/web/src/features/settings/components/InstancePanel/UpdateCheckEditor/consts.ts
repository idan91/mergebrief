import { ApiErrorCodes } from "contract";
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

const UPDATE_CHECK_INVALID = {
  key: "instance.updateCheck.problem.invalid",
} as const;

export const UPDATE_CHECK_COPY: ValueSaveCopy = {
  invalid: UPDATE_CHECK_INVALID,
  refusals: { [ApiErrorCodes.INVALID_REQUEST]: UPDATE_CHECK_INVALID },
};
