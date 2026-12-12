import { InstanceConfigKeys } from "types";

import type { ValueCodec, ValueSaveCopy } from "../value-save/types";
import { buildKeyCodec } from "../value-save/utils";
import {
  parseWaitDraft,
  readSavedWait,
  toWaitConfigValue,
  toWaitDraft,
  type DraftWait,
} from "./utils";

export const DRAFT_WAIT_CODEC: ValueCodec<string, DraftWait> = buildKeyCodec({
  configKey: InstanceConfigKeys.DRAFT_DEBOUNCE,
  readEntry: readSavedWait,
  toConfigValue: toWaitConfigValue,
  toDraft: toWaitDraft,
  parseDraft: parseWaitDraft,
});

export const DRAFT_WAIT_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.draft-debounce-invalid" },
};
