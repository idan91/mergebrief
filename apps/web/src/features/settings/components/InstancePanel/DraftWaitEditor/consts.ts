import { InstanceConfigKeys } from "types";

import {
  readSavedNumber,
  toKnobConfigValue,
  toNumberDraft,
} from "../knob-save/utils";
import type { ValueCodec, ValueSaveCopy } from "../value-save/types";
import { buildKeyCodec } from "../value-save/utils";
import { parseWaitDraft, type DraftWait } from "./utils";

export const DRAFT_WAIT_CODEC: ValueCodec<string, DraftWait> = buildKeyCodec({
  configKey: InstanceConfigKeys.DRAFT_DEBOUNCE,
  readEntry: readSavedNumber,
  toConfigValue: toKnobConfigValue,
  toDraft: toNumberDraft,
  parseDraft: parseWaitDraft,
});

export const DRAFT_WAIT_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.draft-debounce-invalid" },
};
